/**
 * JAMB Quiz - Weekly Ranking
 *
 * Shows the current week's leaderboard (ranked by average quiz score),
 * submits each finished quiz to /api/leaderboard, and claims last week's
 * top-3 prize (15 / 10 / 5 pts) when the server awards one.
 *
 * When the serverless API is unavailable (for example `vite dev` locally),
 * it falls back to a clearly-labelled local preview board stored in
 * localStorage so the UI can still be reviewed.
 */

import JAMB_STATE from './state.js';
import JAMB_UTILS from './utils.js';
import JAMB_POINTS from './points.js';
import JAMB_NICKNAME from './nickname.js';

const JAMB_LEADERBOARD = (function() {
  'use strict';

  const state = JAMB_STATE;
  const utils = JAMB_UTILS;
  const points = JAMB_POINTS;
  const nickname = JAMB_NICKNAME;

  const DAY_MS = 24 * 60 * 60 * 1000;
  const HOUR_MS = 60 * 60 * 1000;
  const WAT_OFFSET_MS = HOUR_MS; // West Africa Time, UTC+1 all year.
  const API_PATH = '/api/leaderboard';
  const LOCAL_KEY = 'jamb_lb_local_v1';
  const REWARD_KEY = 'jamb_lb_last_reward';
  const REWARDS = [15, 10, 5];
  const MAX_TOP = 50;
  const VISIBLE_OUTSIDE_PODIUM = 7;

  const DEMO_RIVALS = [
    { id: 'K7M2Q9', avg: 94.5, quizzes: 4, best: 100 },
    { id: 'A3T8P1', avg: 91, quizzes: 3, best: 95 },
    { id: 'Z9R4L2', avg: 84.5, quizzes: 5, best: 90 },
    { id: 'D6W1N8', avg: 78, quizzes: 2, best: 85 },
    { id: 'M2X7C4', avg: 69.5, quizzes: 3, best: 75 }
  ];

  let expanded = false;
  let toggleBound = false;
  let nameBound = false;
  let lastPayload = null;

  function round2(n) {
    return Math.round(n * 100) / 100;
  }

  function getUserId() {
    return state.getUserId() || localStorage.getItem('jamb_uid') || 'GUEST';
  }

  function myNickname() {
    return nickname.get();
  }

  // Keep week boundaries identical to api/leaderboard.js.
  function weekInfo(nowMs) {
    const now = typeof nowMs === 'number' ? nowMs : Date.now();
    const local = new Date(now + WAT_OFFSET_MS);
    const y = local.getUTCFullYear();
    const m = local.getUTCMonth();
    const d = local.getUTCDate();
    const isoDay = local.getUTCDay() || 7;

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

  function formatPct(value) {
    const n = Number(value) || 0;
    const rounded = Math.round(n * 10) / 10;
    const text = Math.abs(rounded - Math.round(rounded)) < 0.05
      ? String(Math.round(rounded))
      : rounded.toFixed(1);
    return text + '%';
  }

  function quizCount(n) {
    const count = Number(n) || 0;
    return count + (count === 1 ? ' quiz' : ' quizzes');
  }

  function timeLeft(endsAt) {
    const ms = Math.max(0, Number(endsAt) - Date.now());
    const days = Math.floor(ms / DAY_MS);
    const hours = Math.floor((ms % DAY_MS) / HOUR_MS);
    const mins = Math.max(1, Math.floor((ms % HOUR_MS) / 60000));
    if (days > 0) return days + 'd ' + hours + 'h';
    if (hours > 0) return hours + 'h ' + mins + 'm';
    return mins + 'm';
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
        nickname: String(e.nickname || e.name || '')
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

  function scorePct(score) {
    const s = score || {};
    const total = Number(s.total);
    const correct = Number(s.correct);
    if (isFinite(total) && total > 0 && isFinite(correct)) {
      return Math.max(0, Math.min(100, round2(correct / total * 100)));
    }
    const pct = Number(s.percentage);
    return isFinite(pct) ? Math.max(0, Math.min(100, round2(pct))) : 0;
  }

  function toRows(ranked, myId) {
    const myName = myNickname();
    return ranked.map(function(entry, index) {
      const isYou = entry.id === myId;
      const nick = String(entry.nickname || '');
      return {
        rank: index + 1,
        name: isYou ? (nick || myName || 'You') : (nick || 'Player ' + String(entry.id).slice(0, 3).toUpperCase()),
        isYou: isYou,
        avg: round2(entry.avg),
        quizzes: entry.quizzes,
        best: round2(entry.best)
      };
    });
  }

  // ============ SERVER ============

  function requestLive(action, extra) {
    const body = Object.assign({ action: action, userId: getUserId() }, extra || {});
    return fetch(API_PATH, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    }).then(function(res) {
      if (!res || !res.ok) throw new Error('Leaderboard request failed');
      return res.json();
    }).then(function(data) {
      if (!data || data.success !== true) throw new Error('Leaderboard unavailable');
      return data;
    });
  }

  // ============ LOCAL PREVIEW FALLBACK ============

  function readLocalRaw() {
    try {
      return JSON.parse(localStorage.getItem(LOCAL_KEY) || 'null');
    } catch (e) {
      return null;
    }
  }

  function saveLocal(data) {
    try {
      localStorage.setItem(LOCAL_KEY, JSON.stringify(data));
    } catch (e) { /* storage full or blocked */ }
  }

  function seedLocal(week, myId) {
    const entries = {};
    const base = Date.now();
    DEMO_RIVALS.forEach(function(rival, i) {
      entries[rival.id] = {
        avg: rival.avg,
        quizzes: rival.quizzes,
        best: rival.best,
        firstAt: base - (200 - i * 10) * 1000,
        updatedAt: base,
        demo: true
      };
    });
    // Seed "You" inside the podium so local preview shows the real layout.
    entries[myId] = {
      avg: 92,
      quizzes: 2,
      best: 95,
      firstAt: base - 150 * 1000,
      updatedAt: base,
      demo: true,
      nickname: myNickname()
    };
    return { week: week, entries: entries };
  }

  function getLocalStore() {
    const info = weekInfo(Date.now());
    const myId = getUserId();
    const raw = readLocalRaw();
    if (!raw || raw.week !== info.week || !raw.entries) {
      const seeded = seedLocal(info.week, myId);
      saveLocal(seeded);
      return { info: info, store: seeded };
    }
    return { info: info, store: raw };
  }

  function localPayload() {
    const data = getLocalStore();
    const myId = getUserId();
    const rows = toRows(rankEntries(data.store.entries), myId);
    const me = rows.filter(function(row) { return row.isYou; })[0] || null;
    return {
      success: true,
      mode: 'local',
      week: data.info.week,
      startsAt: data.info.startsAt,
      endsAt: data.info.endsAt,
      rewards: REWARDS.slice(),
      totalPlayers: rows.length,
      entries: rows.slice(0, MAX_TOP),
      me: me
    };
  }

  function submitLocal(score) {
    const data = getLocalStore();
    const myId = getUserId();
    const now = Date.now();
    const pct = scorePct(score);
    const prevRaw = data.store.entries[myId];
    const prev = (prevRaw && !prevRaw.demo) ? prevRaw : { quizzes: 0, sum: 0, best: 0, firstAt: now };
    const quizzes = (Number(prev.quizzes) || 0) + 1;
    const sum = round2((Number(prev.sum) || 0) + pct);

    data.store.entries[myId] = {
      quizzes: quizzes,
      sum: sum,
      avg: round2(sum / quizzes),
      best: Math.max(Number(prev.best) || 0, pct),
      firstAt: Number(prev.firstAt) || now,
      updatedAt: now,
      demo: false,
      nickname: myNickname() || prev.nickname || ''
    };
    saveLocal(data.store);
    return localPayload();
  }

  // ============ RENDERING ============

  function make(tag, className, text) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined) el.textContent = text;
    return el;
  }

  function renderReward() {
    const el = utils.$('lbReward');
    if (!el) return;

    let last = null;
    try {
      last = JSON.parse(localStorage.getItem(REWARD_KEY) || 'null');
    } catch (e) {
      last = null;
    }

    const fresh = last && last.points > 0 && last.at && (Date.now() - last.at) < 14 * DAY_MS;
    if (!fresh) {
      el.hidden = true;
      el.innerHTML = '';
      return;
    }

    el.hidden = false;
    el.innerHTML = '<i class="fas fa-trophy"></i> Last week: you finished <strong>#' +
      Number(last.rank) + '</strong> and earned <strong>+' + Number(last.points) + ' pts</strong>';
  }

  function renderMe(payload) {
    const el = utils.$('lbMe');
    if (!el) return;
    el.innerHTML = '';

    const me = payload.me;
    if (!me) {
      el.className = 'lb-me is-empty';
      const icon = make('div', 'lb-empty-icon');
      icon.innerHTML = '<i class="fas fa-trophy"></i>';
      el.appendChild(icon);
      el.appendChild(make('div', 'lb-me-title', 'Take a quiz to enter this week\'s ranking'));
      el.appendChild(make('div', 'lb-me-sub', 'Your average quiz score this week decides your position.'));
      const nameBtn = make('button', 'lb-name-btn');
      nameBtn.type = 'button';
      nameBtn.innerHTML = '<i class="fas fa-pen"></i> ' + (myNickname() ? 'Edit nickname' : 'Set nickname');
      nameBtn.addEventListener('click', function() { nickname.openEdit(); });
      el.appendChild(nameBtn);
      return;
    }

    const rank = Number(me.rank) || 0;
    const topThree = rank >= 1 && rank <= 3;
    el.className = 'lb-me' + (topThree ? ' is-podium' : '');

    const badge = make('div', 'lb-me-rank' + (topThree ? ' rank-' + rank : ''), '#' + rank);
    const info = make('div', 'lb-me-info');
    info.appendChild(make('div', 'lb-me-title', 'You\'re #' + rank + ' this week'));
    info.appendChild(make('div', 'lb-me-sub',
      'Avg ' + formatPct(me.avg) + ' · ' + quizCount(me.quizzes)));

    const tagRow = make('div', 'lb-me-tagrow');
    const tag = make('div', 'lb-me-tag' + (topThree ? ' prize' : ''));
    tag.innerHTML = topThree
      ? '<i class="fas fa-gift"></i> On track for ' + Number(payload.rewards[rank - 1]) + ' pts'
      : '<i class="fas fa-arrow-up"></i> Top 3 earn weekly points';
    tagRow.appendChild(tag);

    const nameBtn = make('button', 'lb-name-btn');
    nameBtn.type = 'button';
    nameBtn.innerHTML = '<i class="fas fa-pen"></i> ' + (myNickname() ? 'Edit nickname' : 'Set nickname');
    nameBtn.addEventListener('click', function() { nickname.openEdit(); });
    tagRow.appendChild(nameBtn);
    info.appendChild(tagRow);

    el.appendChild(badge);
    el.appendChild(info);
  }

  function buildPodiumItem(entry) {
    const item = make('div', 'lb-podium-item rank-' + entry.rank + (entry.isYou ? ' is-you' : ''));
    const medal = make('div', 'lb-medal');
    medal.innerHTML = entry.rank === 1
      ? '<i class="fas fa-crown"></i>'
      : '<i class="fas fa-medal"></i>';
    item.appendChild(medal);
    item.appendChild(make('div', 'lb-podium-name', entry.name));
    item.appendChild(make('div', 'lb-podium-avg', formatPct(entry.avg)));
    item.appendChild(make('div', 'lb-podium-sub', quizCount(entry.quizzes)));
    item.appendChild(make('div', 'lb-podium-bar', String(entry.rank)));
    return item;
  }

  function buildRow(entry) {
    const row = make('div', 'lb-row' + (entry.isYou ? ' is-you' : ''));
    row.appendChild(make('span', 'lb-row-rank', '#' + entry.rank));

    const avatarText = entry.isYou ? 'YOU' : entry.name.replace(/^Player /, '').slice(0, 3).toUpperCase();
    row.appendChild(make('span', 'lb-row-avatar', avatarText));

    const info = make('div', 'lb-row-info');
    info.appendChild(make('div', 'lb-row-name', entry.name));
    info.appendChild(make('div', 'lb-row-sub',
      quizCount(entry.quizzes) + ' · best ' + formatPct(entry.best)));
    row.appendChild(info);
    row.appendChild(make('div', 'lb-row-avg', formatPct(entry.avg)));
    return row;
  }

  function renderBoard(payload) {
    const board = utils.$('lbBoard');
    if (!board) return;
    board.innerHTML = '';

    const toggle = utils.$('lbToggle');
    const entries = Array.isArray(payload.entries) ? payload.entries : [];

    if (entries.length === 0) {
      if (toggle) toggle.style.display = 'none';
      const empty = make('div', 'lb-empty');
      empty.appendChild(make('div', 'lb-empty-title', 'No scores yet this week'));
      empty.appendChild(make('div', 'lb-empty-sub', 'Finish a quiz to become the first name on the board.'));
      board.appendChild(empty);
      return;
    }

    const topThree = entries.filter(function(e) { return e.rank <= 3; });
    const byRank = {};
    topThree.forEach(function(e) { byRank[e.rank] = e; });
    const podiumOrder = [byRank[2], byRank[1], byRank[3]].filter(Boolean);

    if (podiumOrder.length) {
      const podium = make('div', 'lb-podium');
      podiumOrder.forEach(function(entry) {
        podium.appendChild(buildPodiumItem(entry));
      });
      board.appendChild(podium);
    }

    const rest = entries.filter(function(e) { return e.rank > 3; });
    const visibleRest = expanded ? rest : rest.slice(0, VISIBLE_OUTSIDE_PODIUM);
    if (visibleRest.length) {
      const list = make('div', 'lb-list');
      visibleRest.forEach(function(entry) {
        list.appendChild(buildRow(entry));
      });
      board.appendChild(list);
    }

    if (toggle) {
      const canExpand = rest.length > VISIBLE_OUTSIDE_PODIUM;
      toggle.style.display = canExpand ? 'inline-flex' : 'none';
      if (canExpand) {
        toggle.innerHTML = expanded
          ? '<i class="fas fa-chevron-up"></i> Show less'
          : '<i class="fas fa-chevron-down"></i> View full ranking (' + Number(payload.totalPlayers || entries.length) + ')';
      }
    }
  }

  function render(payload) {
    if (!payload) return;
    lastPayload = payload;
    expanded = false;

    const resetEl = utils.$('lbReset');
    if (resetEl) {
      resetEl.textContent = payload.endsAt ? 'Ends in ' + timeLeft(payload.endsAt) : 'Resets weekly';
      resetEl.title = 'Week resets Monday 00:00 WAT';
    }

    const modeEl = utils.$('lbMode');
    if (modeEl) modeEl.hidden = payload.mode !== 'local';

    const noteEl = utils.$('lbNote');
    if (noteEl) {
      noteEl.textContent = payload.mode === 'local'
        ? 'Preview standings with demo players — the live ranking activates after deploy. Top 3 at week\'s end earn 15 / 10 / 5 pts automatically.'
        : 'Ranked by average quiz score this week. Top 3 at week\'s end earn 15 / 10 / 5 pts automatically.';
    }

    renderMe(payload);
    renderBoard(payload);
    renderReward();
  }

  function renderResultRank(payload) {
    const el = utils.$('resultRank');
    if (!el) return;
    if (payload && payload.me) {
      el.hidden = false;
      el.innerHTML = '<i class="fas fa-trophy"></i> Weekly ranking: <strong>#' +
        Number(payload.me.rank) + '</strong> · Avg ' + formatPct(payload.me.avg);
    } else {
      el.hidden = true;
      el.innerHTML = '';
    }
  }

  // ============ ACTIONS ============

  function loadBoard() {
    return requestLive('get')
      .then(function(data) {
        render(data);
        return data;
      })
      .catch(function() {
        const data = localPayload();
        render(data);
        return data;
      });
  }

  function claimWeeklyReward() {
    return requestLive('claim_reward')
      .then(function(data) {
        if (data && data.awarded && data.points > 0) {
          points.addPoints(data.points);
          try {
            localStorage.setItem(REWARD_KEY, JSON.stringify({
              rank: data.rank,
              points: data.points,
              week: data.week,
              at: Date.now()
            }));
          } catch (e) { /* ignore */ }
          utils.showToast('Weekly prize: #' + data.rank + ' last week · +' + data.points + ' pts!', 'green');
          renderReward();
        }
        return data;
      })
      .catch(function() { return null; });
  }

  function updateLocalNickname(name) {
    const data = getLocalStore();
    const myId = getUserId();
    if (data.store.entries[myId]) {
      data.store.entries[myId].nickname = name || '';
      saveLocal(data.store);
    }
  }

  // Called when the player saves a new nickname in the nickname modal.
  function setNickname(name) {
    const clean = nickname.sanitize(name || '');
    updateLocalNickname(clean);

    if (!clean) {
      if (lastPayload && lastPayload.mode === 'local') render(localPayload());
      return Promise.resolve(lastPayload);
    }

    return requestLive('set_name', { nickname: clean })
      .then(function(data) {
        render(data);
        return data;
      })
      .catch(function() {
        const data = localPayload();
        render(data);
        return data;
      });
  }

  function setup() {
    if (!toggleBound) {
      const toggle = utils.$('lbToggle');
      if (toggle) {
        toggleBound = true;
        toggle.addEventListener('click', function() {
          expanded = !expanded;
          if (lastPayload) renderBoard(lastPayload);
        });
      }
    }
    if (!nameBound) {
      nameBound = true;
      nickname.onChange(function(name) { setNickname(name); });
    }
    return Promise.all([loadBoard(), claimWeeklyReward()]).then(function(results) {
      return results[0];
    });
  }

  function recordScore(score) {
    const payload = {
      score: scorePct(score),
      correct: score && score.correct,
      total: score && score.total,
      nickname: myNickname()
    };
    return requestLive('submit', payload)
      .then(function(data) {
        render(data);
        renderResultRank(data);
        return data;
      })
      .catch(function() {
        const data = submitLocal(score);
        render(data);
        renderResultRank(data);
        return data;
      });
  }

  return {
    setup: setup,
    recordScore: recordScore,
    refresh: loadBoard,
    setNickname: setNickname,
    getWeekInfo: weekInfo,
    _test: {
      weekInfo: weekInfo,
      rankEntries: rankEntries,
      scorePct: scorePct,
      formatPct: formatPct
    }
  };
})();

export default JAMB_LEADERBOARD;
