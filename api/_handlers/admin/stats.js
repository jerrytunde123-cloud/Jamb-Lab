/**
 * GET /api/admin/stats
 * Returns dashboard KPIs + 14-day traffic history.
 */

const auth = require('../../_utils/auth');
const kv = require('../../_utils/kv');
const pinsStore = require('../../_utils/pins');

function dayOffset(offset) {
  const d = new Date();
  d.setDate(d.getDate() - offset);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

module.exports = async function handler(req, res) {
  auth.noStore(res);
  if (!auth.requireAuth(req, res)) return;
  if (req.method !== 'GET') return res.status(405).json({ success: false });

  try {
    const dates = [];
    for (let i = 13; i >= 0; i--) dates.push(dayOffset(i));

    // Fetch every KV value concurrently. Reading the 14 days one by one made
    // the dashboard crawl (28 sequential round-trips) whenever Upstash added
    // even modest latency.
    const [totalRaw, dailyRaw, usersRaw, bankRaw, pins, tasksRaw] = await Promise.all([
      kv.getJSON('jamb:traffic:total'),
      Promise.all(dates.map(function(dateKey) {
        return Promise.all([
          kv.getJSON('jamb:traffic:' + dateKey),
          kv.scard('jamb:visitors:' + dateKey)
        ]);
      })),
      kv.getJSON('jamb:users'),
      kv.getJSON('jamb:questions'),
      pinsStore.listPins(),
      kv.getJSON('jamb:tasks')
    ]);

    // Traffic
    const totalPings = parseInt(totalRaw, 10) || 0;
    const daily = dates.map(function(date, i) {
      return {
        date: date,
        pings: parseInt(dailyRaw[i][0], 10) || 0,
        unique: parseInt(dailyRaw[i][1], 10) || 0
      };
    });

    // Users
    const users = (usersRaw && typeof usersRaw === 'object') ? usersRaw : {};
    const userKeys = Object.keys(users);
    const today = dates[dates.length - 1];
    const todayStart = new Date(today + 'T00:00:00').getTime();
    const activeToday = userKeys.filter(function(k) {
      return users[k] && (users[k].lastSeen || 0) >= todayStart;
    }).length;

    // Questions
    const bank = (bankRaw && typeof bankRaw === 'object') ? bankRaw : {};
    const subjectCount = Object.keys(bank).length;
    const questionCount = Object.values(bank).reduce(function(sum, s) {
      return sum + ((s && s.questions && s.questions.length) || 0);
    }, 0);

    // Pins (same store as the PINs page and the public redeem endpoint)
    const pinKeys = Object.keys(pins || {});
    const usedPins = pinKeys.filter(function(k) { return pins[k] && pins[k].used; }).length;
    const unusedPins = pinKeys.length - usedPins;

    // Tasks
    const tasks = Array.isArray(tasksRaw) ? tasksRaw : [];

    return res.status(200).json({
      success: true,
      stats: {
        traffic: {
          totalPings,
          daily
        },
        users: {
          total: userKeys.length,
          activeToday
        },
        questions: {
          subjects: subjectCount,
          total: questionCount
        },
        pins: {
          total: pinKeys.length,
          used: usedPins,
          unused: unusedPins
        },
        tasks: {
          total: tasks.length,
          active: tasks.filter(function(t) { return t && t.active !== false; }).length
        }
      }
    });
  } catch (e) {
    console.error('stats error:', e.message);
    return res.status(500).json({ success: false, message: e.message });
  }
};
