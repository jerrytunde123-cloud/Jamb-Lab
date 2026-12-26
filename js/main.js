/**
 * JAMB Quiz - Application entry point
 */

import JAMB_STATE from './state.js';
import JAMB_UTILS from './utils.js';
import JAMB_POINTS from './points.js';
import JAMB_REFERRALS from './referrals.js';
import JAMB_UNLOCK from './unlock.js';
import JAMB_QUESTIONS from './questions.js';
import JAMB_PURCHASE from './purchase.js';
import JAMB_COLLAPSE from './collapse.js';
import JAMB_LEADERBOARD from './leaderboard.js';
import JAMB_NICKNAME from './nickname.js';

const JAMB_APP = (function() {
  'use strict';

  const state = JAMB_STATE;
  const utils = JAMB_UTILS;
  const points = JAMB_POINTS;
  const referrals = JAMB_REFERRALS;
  const unlock = JAMB_UNLOCK;
  const questionsModule = JAMB_QUESTIONS;
  const purchase = JAMB_PURCHASE;
  const leaderboard = JAMB_LEADERBOARD;
  const nickname = JAMB_NICKNAME;
  const config = state.getConfig();
  let started = false;

  function init() {
    if (started) return;
    started = true;
    
    // Create/read the visitor ID before pinging so the first-ever visit is
    // counted as that visitor's unique view (not as "anon").
    const visitorId = referrals.getUserId();

    // Anonymous ping for the /admin traffic dashboard (same-origin).
    fetch('/api/ping', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ uid: visitorId })
    }).catch(function() {});

    referrals.handleIncomingReferral();
    referrals.setupReferralUI();
    points.updateUI();
    unlock.checkUnlock();
    unlock.bindChannelButtons();
    questionsModule.updateSubjectUI();
    nickname.setup();
    leaderboard.setup();
    points.dailyTopUp();
    questionsModule.loadQuestionBank().then(function(bank) {
      if (bank) openSubjectDeepLink();
    });
    setupEventListeners();
    JAMB_COLLAPSE.setupCollapsibleCards();
    purchase.setupBuyPointsUI();
    purchase.setupSendPointsUI();
    registerServiceWorker();
  }

  // Enables install-to-home-screen on Android. Safe no-op where unsupported.
  function registerServiceWorker() {
    if (!import.meta.env || !import.meta.env.PROD) return;
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    window.addEventListener('load', function() {
      navigator.serviceWorker.register('/sw.js').catch(function() {});
    });
  }

  function setupEventListeners() {
    const startQuizBtn = utils.$('startQuizBtn');
    if (startQuizBtn) startQuizBtn.addEventListener('click', onStartQuiz);

    const showMoreBtn = utils.$('showMoreSubjectsBtn');
    if (showMoreBtn) {
      showMoreBtn.addEventListener('click', function() {
        questionsModule.toggleShowMoreSubjects();
      });
    }

    const prevBtn = utils.$('prevBtn');
    if (prevBtn) prevBtn.addEventListener('click', function() { questionsModule.prevQuestion(); });
    const nextBtn = utils.$('nextBtn');
    if (nextBtn) nextBtn.addEventListener('click', function() { questionsModule.nextQuestion(); });
    const submitBtn = utils.$('submitBtn');
    if (submitBtn) submitBtn.addEventListener('click', function() { questionsModule.finishQuiz(); });
    const restartBtn = utils.$('restartBtn');
    if (restartBtn) restartBtn.addEventListener('click', function() { questionsModule.restartQuiz(); });

    setupTelegramBonus();
    setupShareButtons();
    setupModal();
    setupBottomNav();
  }

  // Highlight the tab that matches the section currently in view.
  function setupBottomNav() {
    const nav = document.querySelector('.app-nav');
    if (!nav) return;

    const items = Array.prototype.slice.call(nav.querySelectorAll('.app-nav-item'));
    if (!items.length) return;

    function activate(id) {
      items.forEach(function(item) {
        item.classList.toggle('active', item.getAttribute('data-nav') === id);
      });
    }

    items.forEach(function(item) {
      item.addEventListener('click', function() {
        activate(item.getAttribute('data-nav'));
      });
    });

    function update() {
      const probe = window.innerHeight * 0.35;
      let current = 'top';
      items.forEach(function(item) {
        const el = document.getElementById(item.getAttribute('data-nav'));
        if (el && el.getBoundingClientRect().top <= probe) {
          current = item.getAttribute('data-nav');
        }
      });
      activate(current);
    }

    window.addEventListener('scroll', update, { passive: true });
    update();
  }

  function onStartQuiz() {
    if (!state.isUnlocked()) {
      unlock.showUnlockModal();
      return;
    }

    // Hidden Telegram step: the first Start tap opens the channel and the
    // quiz starts when the user returns. A second tap starts immediately.
    handleContinue();
  }

  // Start the quiz once the hidden Telegram step has been satisfied.
  // On the first quiz, ask for a ranking nickname before it begins.
  function startQuiz() {
    const run = function() {
      if (questionsModule.tryStartQuiz()) {
        unlock.hideUnlockModal();
      }
    };
    nickname.ensure(run);
  }

  // Shared subject link, e.g. /?subject=mathematics (generated by /admin/share).
  // Pre-selects that subject and opens its quiz once the user has joined the
  // compulsory channels; the usual points cost still applies.
  function readSharedSubject() {
    try {
      if (typeof window === 'undefined' || !window.location) return '';
      return new URLSearchParams(window.location.search || '').get('subject') || '';
    } catch (e) {
      return '';
    }
  }

  function openSubjectDeepLink() {
    const raw = readSharedSubject();
    if (!raw) return;
    const key = questionsModule.findSubjectKey(raw);
    if (!key) return;
    if (!questionsModule.selectOnlySubject(key)) return;

    // Drop ?subject= after handling so a reload doesn't re-trigger the quiz.
    try {
      if (window.history && typeof window.history.replaceState === 'function') {
        window.history.replaceState({}, '', window.location.pathname + window.location.hash);
      }
    } catch (e) { /* ignore */ }

    const subjectsEl = utils.$('subjects');
    if (subjectsEl && typeof subjectsEl.scrollIntoView === 'function') {
      try { subjectsEl.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (e) { /* ignore */ }
    }

    Promise.resolve(questionsModule.ensureSubjectLoaded(key)).then(function() {
      // If the visitor changed the selection while rows were loading, leave
      // them in control instead of overriding their choice.
      const selected = state.getSelectedSubjects();
      if (selected.length !== 1 || selected[0] !== key) return;
      onStartQuiz();
    });
  }

  function handleContinue() {
    if (unlock.continueToTelegram()) return;
    startQuiz();
  }

  function setupTelegramBonus() {
    const btn = utils.$('tgChannelBtn');
    const row = utils.$('bonusRowTg');
    if (!btn) return;

    const key = 'tg_channel';
    const amount = config.POINTS.TG_CHANNEL_BONUS;

    if (localStorage.getItem('jamb_perm_' + key) === 'yes') {
      btn.classList.add('claimed');
      if (row) row.classList.add('claimed');
    }

    btn.addEventListener('click', function() {
      if (localStorage.getItem('jamb_perm_' + key) === 'yes') {
        utils.showToast('Already claimed', 'red');
        return;
      }
      localStorage.setItem('jamb_perm_' + key, 'yes');
      btn.classList.add('claimed');
      if (row) row.classList.add('claimed');
      points.addPoints(amount);
      utils.showToast('+' + amount + ' points!', 'green');
    });
  }

  function setupShareButtons() {
    const shares = [
      { id: 'shareFriendsBtn', name: 'friends' },
      { id: 'shareGroupsBtn', name: 'groups' },
      { id: 'shareClassBtn', name: 'class' }
    ];

    shares.forEach(function(item) {
      const btn = utils.$(item.id);
      if (!btn) return;

      if (utils.isToday('share_' + item.name)) {
        btn.classList.add('claimed');
      }

      btn.addEventListener('click', function() {
        if (utils.isToday('share_' + item.name)) {
          utils.showToast('Already claimed today', 'red');
          return;
        }
        utils.markToday('share_' + item.name);
        btn.classList.add('claimed');
        points.addPoints(config.POINTS.SHARE_REWARD);
        utils.showToast('+' + config.POINTS.SHARE_REWARD + ' points for sharing!', 'green');
      });
    });

    const shareRef = utils.$('shareRefBtn');
    if (shareRef) {
      shareRef.addEventListener('click', function() {
        points.addPoints(config.POINTS.SHARE_REWARD);
        utils.showToast('+' + config.POINTS.SHARE_REWARD + ' points for sharing invite link!', 'green');
      });
    }
  }

  function setupModal() {
    const cancelBtn = utils.$('modalCancelBtn');
    if (cancelBtn) cancelBtn.addEventListener('click', function() {
      unlock.hideUnlockModal();
    });

    const proceedBtn = utils.$('modalProceedBtn');
    if (proceedBtn) {
      proceedBtn.addEventListener('click', function() {
        if (!state.isUnlocked()) {
          unlock.checkUnlock();
        }
        if (!state.isUnlocked()) {
          utils.showToast('Join both channels first', 'red');
          return;
        }

        // First tap opens the hidden Telegram channel; coming back starts
        // the quiz. Tapping again starts immediately if the return was not
        // detected (or the Telegram tab was closed).
        handleContinue();
      });
    }

    // Returning from the Telegram channel continues straight into the quiz.
    unlock.setupContinueGate(startQuiz);

    const overlay = utils.$('unlockModal');
    if (overlay) {
      overlay.addEventListener('click', function(e) {
        if (e.target === overlay) unlock.hideUnlockModal();
      });
    }
  }

  return {
    init: init
  };
})();

document.addEventListener('DOMContentLoaded', function() {
  JAMB_APP.init();
});

export default JAMB_APP;
