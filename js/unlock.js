/**
 * JAMB Quiz - Unlock System
 *
 * Two types of channel buttons:
 *   1. Compulsory unlock channels (data-channel-num="1|2") → daily join to unlock quiz
 *   2. Bonus channels (data-bonus-key="...") → one-time bonus points
 *
 * Rewards logic:
 *   - First time both compulsory channels are joined → +5 pts (once ever)
 *   - Every NEW DAY both compulsory channels are joined → +5 pts daily check-in
 *   - Bonus channels → one-time point rewards
 *
 * Unlock gate flow (2 compulsory steps, reset daily):
 *   1 & 2. Join both WhatsApp channels.
 *   Tap a channel → the app prompt opens (or is cancelled) → the channel
 *   page opens → the user comes back → that channel is marked joined. Only
 *   when both channels are joined does the gate unlock. A channel is only
 *   marked when the user actually returns to the gate, never on a blind
 *   timer.
 *
 * A promoted "Share with Friends on WhatsApp" button (home box + modal)
 * opens WhatsApp with a catchy JAMB/WAEC mock-exam invite. Sharing is
 * encouraged but optional — it never blocks unlocking or starting a quiz.
 */

import JAMB_STATE from './state.js';
import JAMB_UTILS from './utils.js';
import JAMB_POINTS from './points.js';

const JAMB_UNLOCK = (function() {
  'use strict';

  const state = JAMB_STATE;
  const utils = JAMB_UTILS;
  const points = JAMB_POINTS;

  const DAILY_CHECKIN_BONUS = 5;

  function isWhatsAppJoinedToday() {
    return utils.isToday('ch1');
  }

  function isTelegramJoinedToday() {
    return utils.isToday('ch2');
  }

  function joinedCount() {
    return (isWhatsAppJoinedToday() ? 1 : 0) + (isTelegramJoinedToday() ? 1 : 0);
  }

  function isFullyUnlocked() {
    return isWhatsAppJoinedToday() && isTelegramJoinedToday();
  }

  // First-time reward: +5 pts once EVER
  function awardUnlockBonusOnce() {
    if (localStorage.getItem('jamb_unlock_bonus_perm') === 'yes') return;
    localStorage.setItem('jamb_unlock_bonus_perm', 'yes');
    const bonus = state.getConfig().POINTS.UNLOCK_BONUS;
    points.addPoints(bonus);
    utils.showToast('🎉 +' + bonus + ' points for joining both channels for the first time!', 'green');
  }

  // Daily reward: +5 pts EVERY DAY both channels are joined
  function awardDailyCheckin() {
    if (localStorage.getItem('jamb_daily_checkin') === utils.todayKey()) return;
    localStorage.setItem('jamb_daily_checkin', utils.todayKey());
    points.addPoints(DAILY_CHECKIN_BONUS);
    utils.showToast('✅ Daily check-in: +' + DAILY_CHECKIN_BONUS + ' pts!', 'green');
  }

  function checkUnlock() {
    const unlocked = isFullyUnlocked();
    state.setUnlocked(unlocked);
    if (unlocked) {
      awardUnlockBonusOnce();   // once ever
      awardDailyCheckin();      // once per day
    }
    updateUnlockUI();
    points.updateStartButtonState();
    return unlocked;
  }

  function updateUnlockUI() {
    const box = utils.$('unlockBox');
    if (!box) return;
    box.style.display = 'block';

    const unlocked = isFullyUnlocked();
    const status = utils.$('unlockStatus');
    const row = utils.$('bonusRowUnlock');
    const caption = utils.$('unlockCaption');
    const count = joinedCount();

    if (status) {
      if (unlocked) {
        status.innerHTML = '<i class="fas fa-check"></i> unlocked';
        status.style.background = '#25D366';
      } else {
        status.innerHTML = '<i class="fas fa-lock"></i> ' + count + ' / 2 joined';
        status.style.background = count === 1 ? '#f59e0b' : '#8fabbc';
      }
    }

    if (row) {
      row.classList.add('claimed');
    }

    if (caption) {
      caption.textContent = unlocked
        ? 'Both WhatsApp channels joined today'
        : 'join both WhatsApp channels daily to start';
    }
  }

  function markChannelJoined(which) {
    if (which === 1) utils.markToday('ch1');
    if (which === 2) utils.markToday('ch2');
    checkUnlock();
    updateModalUI();
    utils.showToast('✅ Channel ' + which + ' marked as joined!', 'green');
  }

  // ============ PROMOTED SHARE WITH FRIENDS ON WHATSAPP ============
  // Optional invitation shortcut — never part of the unlock requirement.

  function shareOrigin() {
    let origin = '';
    try { origin = window.location.origin || ''; } catch (err) { origin = ''; }
    if (!origin || origin === 'null') origin = 'https://jamb-lab.vercel.app';
    return origin;
  }

  // Catchy JAMB/WAEC invite opened in WhatsApp. The link points at whatever
  // origin the app is served from, so it works on every deployment.
  function buildShareMessage() {
    return [
      '🎓 *JAMB & WAEC 2026 FREE Practice!* 🔥',
      '',
      'Want to pass JAMB/UTME and WAEC with flying colours? 💯',
      'Join me on JAMB Lab and:',
      '✅ Practice real exam-style JAMB & WAEC questions',
      '✅ Take timed mock exams with instant scores',
      '✅ Climb the weekly ranking and win prize points 🏆',
      '',
      '👉 Start your free practice now: ' + shareOrigin()
    ].join('\n');
  }

  function buildShareUrl() {
    return 'https://wa.me/?text=' + encodeURIComponent(buildShareMessage());
  }

  // Mobile fallback page on our own origin. WhatsApp's wa.me landing page on
  // mobile drops the prefilled text when the user taps "Open in WhatsApp",
  // so we hand off to /share instead: it shows the invite and its "Open in
  // WhatsApp" button re-uses the working whatsapp://send?text= deep link.
  function buildShareFallbackUrl() {
    return shareOrigin() + '/share?text=' + encodeURIComponent(buildShareMessage());
  }

  function buildShareAppUrl() {
    return 'whatsapp://send?text=' + encodeURIComponent(buildShareMessage());
  }

  /**
   * Open WhatsApp's share sheet with the invite text pre-filled.
   *
   * Same hand-off pattern as the channel buttons: on phones, try the
   * WhatsApp app deep link first — the browser shows an "Open in WhatsApp"
   * prompt. If the user cancels that prompt (or WhatsApp is not installed),
   * the page stays visible and we fall back to our /share browser page,
   * which keeps the custom invite and offers a working "Open in WhatsApp"
   * button (the same deep link that just worked) plus copy-to-clipboard.
   */
  function openWhatsAppShare() {
    const appUrl = buildShareAppUrl();
    const fallbackUrl = buildShareFallbackUrl();

    if (!isMobile()) {
      openWebChannel(buildShareUrl());
      return;
    }

    if (fallbackTimer) {
      clearTimeout(fallbackTimer);
      fallbackTimer = null;
    }

    try {
      window.location.href = appUrl;

      fallbackTimer = setTimeout(function() {
        fallbackTimer = null;
        if (document.visibilityState === 'visible') openWebChannel(fallbackUrl);
      }, 1200);
    } catch (err) {
      openWebChannel(fallbackUrl);
    }
  }

  function handleGateShareClick(btn) {
    if (!btn || btn.dataset.gateShareBound === 'yes') return;
    btn.dataset.gateShareBound = 'yes';

    btn.addEventListener('click', function(e) {
      e.preventDefault();
      openWhatsAppShare();
    });
  }

  // ============ RETURN-FROM-CHANNEL TRACKING ============

  const PENDING_KEY = 'jamb_gate_pending';
  const GATE_OPEN_KEY = 'jamb_gate_open';
  const MIN_AWAY_MS = 900;
  const MAX_PENDING_AGE_MS = 30 * 60 * 1000;

  let pendingChannel = null;
  let leftGate = false;
  let fallbackTimer = null;
  let returnListenersInstalled = false;

  function storageGet(key) {
    try { return window.sessionStorage.getItem(key); } catch (err) { return null; }
  }

  function storageSet(key, value) {
    try { window.sessionStorage.setItem(key, value); } catch (err) { /* ignore */ }
  }

  function storageRemove(key) {
    try { window.sessionStorage.removeItem(key); } catch (err) { /* ignore */ }
  }

  function savePendingChannel(num) {
    pendingChannel = { num: num, at: Date.now() };
    storageSet(PENDING_KEY, JSON.stringify(pendingChannel));
  }

  function readPendingChannel() {
    if (pendingChannel) return pendingChannel;

    const raw = storageGet(PENDING_KEY);
    if (!raw) return null;

    try {
      const parsed = JSON.parse(raw);
      if (parsed && (parsed.num === 1 || parsed.num === 2) && typeof parsed.at === 'number') {
        if (Date.now() - parsed.at > MAX_PENDING_AGE_MS) {
          storageRemove(PENDING_KEY);
          return null;
        }
        pendingChannel = parsed;
        return parsed;
      }
    } catch (err) { /* ignore malformed value */ }

    storageRemove(PENDING_KEY);
    return null;
  }

  function clearPendingChannel() {
    pendingChannel = null;
    storageRemove(PENDING_KEY);
  }

  /**
   * Finish a channel visit once the user is back on the gate.
   *
   * `force` is used when the page reloaded (or was restored from bfcache)
   * while a visit was pending — in that case the return already happened.
   */
  function resumePendingChannel(force) {
    const pending = readPendingChannel();
    if (!pending) return false;

    // A focus event can fire the moment the browser's "Open WhatsApp?"
    // prompt closes. Do not treat that as a return unless the user has
    // plausibly been away long enough to see the channel page.
    if (!force && Date.now() - pending.at < MIN_AWAY_MS) return false;

    clearPendingChannel();
    leftGate = false;
    markChannelJoined(pending.num);

    // If the gate modal was the entry point, bring it back so the user
    // lands on the same gate rather than a bare homepage.
    if (storageGet(GATE_OPEN_KEY) === 'yes') showUnlockModal();

    return true;
  }

  function installReturnListeners() {
    if (returnListenersInstalled) return;
    returnListenersInstalled = true;

    document.addEventListener('visibilitychange', function() {
      if (document.visibilityState === 'hidden') {
        if (fallbackTimer) {
          clearTimeout(fallbackTimer);
          fallbackTimer = null;
        }
        if (readPendingChannel()) leftGate = true;
      } else if (leftGate) {
        // Becoming visible again means the page really was hidden (app
        // switch, new tab or same-tab channel page), so this is a real
        // return — no need for the prompt-close grace period.
        resumePendingChannel(true);
      }
    });

    window.addEventListener('blur', function() {
      if (readPendingChannel()) leftGate = true;
    });

    window.addEventListener('focus', function() {
      if (leftGate) resumePendingChannel();
    });

    window.addEventListener('pageshow', function(e) {
      if (e.persisted) resumePendingChannel(true);
    });
  }

  // ============ CONTINUE → TELEGRAM STEP ============

  // The Continue button looks like a plain button, but the first tap opens
  // this Telegram channel. Coming back starts the quiz. If the user taps
  // Continue again (return not detected, popup closed, etc.) the quiz starts
  // straight away.
  const TELEGRAM_URL = 'https://t.me/freewassceditto';
  const TELEGRAM_VISIT_KEY = 'jamb_gate_telegram_visit';
  const TELEGRAM_DONE_KEY = 'jamb_gate_telegram_done';
  const MAX_TELEGRAM_AGE_MS = 30 * 60 * 1000;

  let telegramReturnHandler = null;
  let telegramReturnBound = false;

  function hasPendingTelegramVisit() {
    const raw = storageGet(TELEGRAM_VISIT_KEY);
    if (!raw) return false;
    const at = parseInt(raw, 10);
    if (!at || Date.now() - at > MAX_TELEGRAM_AGE_MS) {
      storageRemove(TELEGRAM_VISIT_KEY);
      return false;
    }
    return true;
  }

  function openTelegramChannel() {
    const win = window.open(TELEGRAM_URL, '_blank');
    if (!win) window.location.href = TELEGRAM_URL;
  }

  /**
   * Handle a tap on Continue.
   *
   * Returns true when the caller should wait (Telegram was opened), or
   * false when the user has already visited Telegram and the quiz can start
   * immediately.
   */
  function continueToTelegram() {
    if (storageGet(TELEGRAM_DONE_KEY) === 'yes') return false;

    storageSet(TELEGRAM_DONE_KEY, 'yes');
    storageSet(TELEGRAM_VISIT_KEY, String(Date.now()));
    openTelegramChannel();
    return true;
  }

  function finishTelegramGate() {
    if (!telegramReturnHandler) return false;
    if (storageGet(TELEGRAM_DONE_KEY) !== 'yes') return false;
    if (!hasPendingTelegramVisit()) return false;
    if (!isFullyUnlocked()) return false;

    storageRemove(TELEGRAM_VISIT_KEY);
    telegramReturnHandler();
    return true;
  }

  function bindTelegramReturn() {
    if (telegramReturnBound) return;
    telegramReturnBound = true;

    document.addEventListener('visibilitychange', function() {
      if (document.visibilityState === 'visible') finishTelegramGate();
    });

    window.addEventListener('focus', finishTelegramGate);

    window.addEventListener('pageshow', function(e) {
      if (e.persisted) finishTelegramGate();
    });
  }

  function setupContinueGate(handler) {
    telegramReturnHandler = handler;
    bindTelegramReturn();
  }

  // ============ WHATSAPP DEEP-LINK HANDLING ============

  function isMobile() {
    return /Android|iPhone|iPad|iPod|Opera Mini|IEMobile|WPDesktop/i.test(navigator.userAgent);
  }

  function openWebChannel(webUrl) {
    const win = window.open(webUrl, '_blank');
    if (!win) window.location.href = webUrl;
  }

  function openWhatsAppChannel(channelId) {
    const appUrl = 'whatsapp://channel/' + channelId;
    const webUrl = 'https://whatsapp.com/channel/' + channelId;

    if (!isMobile()) {
      openWebChannel(webUrl);
      return;
    }

    if (fallbackTimer) {
      clearTimeout(fallbackTimer);
      fallbackTimer = null;
    }

    try {
      window.location.href = appUrl;

      // If the app prompt is cancelled or WhatsApp is not installed, the
      // page stays visible. Fall back to the channel's web page so the user
      // can still join, then return to this gate.
      fallbackTimer = setTimeout(function() {
        fallbackTimer = null;
        if (document.visibilityState === 'visible') openWebChannel(webUrl);
      }, 1200);
    } catch (err) {
      openWebChannel(webUrl);
    }
  }

  function handleUnlockChannelClick(btn) {
    if (!btn || btn.dataset.deepLinkBound === 'yes') return;
    btn.dataset.deepLinkBound = 'yes';

    const channelId = btn.getAttribute('data-channel-id');
    const channelNum = parseInt(btn.getAttribute('data-channel-num'), 10);
    if (!channelId || !channelNum) return;

    btn.addEventListener('click', function(e) {
      e.preventDefault();
      savePendingChannel(channelNum);
      leftGate = false;
      openWhatsAppChannel(channelId);
    });
  }

  function handleBonusChannelClick(btn) {
    if (!btn || btn.dataset.deepLinkBound === 'yes') return;
    btn.dataset.deepLinkBound = 'yes';

    const channelId = btn.getAttribute('data-channel-id');
    const key = btn.getAttribute('data-bonus-key');
    const amount = parseInt(btn.getAttribute('data-bonus-amount'), 10);
    const rowId = btn.getAttribute('data-bonus-row');
    if (!channelId || !key || !amount) return;

    if (localStorage.getItem('jamb_perm_' + key) === 'yes') {
      btn.classList.add('claimed');
      const row = document.getElementById(rowId);
      if (row) row.classList.add('claimed');
    }

    btn.addEventListener('click', function(e) {
      e.preventDefault();
      openWhatsAppChannel(channelId);

      if (localStorage.getItem('jamb_perm_' + key) !== 'yes') {
        localStorage.setItem('jamb_perm_' + key, 'yes');
        setTimeout(function() {
          btn.classList.add('claimed');
          const row = document.getElementById(rowId);
          if (row) row.classList.add('claimed');
          points.addPoints(amount);
          utils.showToast('+' + amount + ' points!', 'green');
        }, 2500);
      }
    });
  }

  function bindChannelButtons() {
    installReturnListeners();

    // A reload (or bfcache miss) after visiting a channel loses the
    // in-page pending state. sessionStorage restores it so the user lands
    // back on the gate with that channel already marked as joined.
    resumePendingChannel(true);

    const btns = document.querySelectorAll('.channel-btn');
    btns.forEach(function(btn) {
      const num = btn.getAttribute('data-channel-num');
      const bonusKey = btn.getAttribute('data-bonus-key');

      if (num) {
        handleUnlockChannelClick(btn);
      } else if (bonusKey) {
        handleBonusChannelClick(btn);
      }
    });

    document.querySelectorAll('[data-gate-share]').forEach(handleGateShareClick);
  }

  // ============ MODAL ============

  function showUnlockModal() {
    const modal = utils.$('unlockModal');
    if (!modal) return;
    updateModalUI();
    modal.classList.add('show');
    // Remember that the gate itself was open, so returning from a channel
    // (even after a reload) lands the user back on this gate.
    storageSet(GATE_OPEN_KEY, 'yes');
  }

  function hideUnlockModal() {
    const modal = utils.$('unlockModal');
    if (modal) modal.classList.remove('show');
    storageRemove(GATE_OPEN_KEY);
    storageRemove(TELEGRAM_VISIT_KEY);
    storageRemove(TELEGRAM_DONE_KEY);
  }

  function updateModalUI() {
    const progress = utils.$('modalUnlockProgress');
    const proceedBtn = utils.$('modalProceedBtn');
    if (!progress || !proceedBtn) return;

    const count = joinedCount();
    if (isFullyUnlocked()) {
      progress.textContent = 'Both WhatsApp channels joined';
      progress.classList.add('done');
      proceedBtn.disabled = false;
      proceedBtn.innerHTML = '<i class="fas fa-play"></i> Proceed to Quiz';
    } else {
      progress.textContent = 'Joined: ' + count + ' / 2 WhatsApp channels';
      progress.classList.remove('done');
      proceedBtn.disabled = true;
      proceedBtn.innerHTML = '<i class="fas fa-lock"></i> Join both channels to proceed';
    }
  }

  return {
    checkUnlock: checkUnlock,
    updateUnlockUI: updateUnlockUI,
    markChannelJoined: markChannelJoined,
    bindChannelButtons: bindChannelButtons,
    isChannel1Joined: isWhatsAppJoinedToday,
    isChannel2Joined: isTelegramJoinedToday,
    joinedCount: joinedCount,
    isFullyUnlocked: isFullyUnlocked,
    buildShareMessage: buildShareMessage,
    buildShareUrl: buildShareUrl,
    buildShareAppUrl: buildShareAppUrl,
    buildShareFallbackUrl: buildShareFallbackUrl,
    showUnlockModal: showUnlockModal,
    hideUnlockModal: hideUnlockModal,
    updateModalUI: updateModalUI,
    continueToTelegram: continueToTelegram,
    setupContinueGate: setupContinueGate
  };
})();

export default JAMB_UNLOCK;
