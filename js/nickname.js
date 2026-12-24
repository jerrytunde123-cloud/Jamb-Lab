/**
 * JAMB Quiz - Player Nickname
 *
 * Asks for a nickname on the first quiz, stores it locally and lets other
 * modules (the weekly ranking) react when it changes.
 */

import JAMB_UTILS from './utils.js';

const JAMB_NICKNAME = (function() {
  'use strict';

  const utils = JAMB_UTILS;
  const STORAGE_KEY = 'jamb_nickname';
  const PROMPTED_KEY = 'jamb_nickname_prompted';
  const MIN_LEN = 2;
  const MAX_LEN = 20;

  const listeners = [];
  let bound = false;
  let pending = null;
  let skipHandler = null;
  let mode = 'prompt';

  function sanitize(raw) {
    return String(raw == null ? '' : raw)
      .replace(/[\u0000-\u001f\u007f]/g, '')
      .replace(/[^A-Za-z0-9 ._-]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, MAX_LEN)
      .trim();
  }

  function isValid(raw) {
    const name = sanitize(raw);
    return name.length >= MIN_LEN && name.length <= MAX_LEN && /^[A-Za-z0-9][A-Za-z0-9 ._-]*$/.test(name);
  }

  function get() {
    try {
      return sanitize(localStorage.getItem(STORAGE_KEY) || '') || '';
    } catch (e) {
      return '';
    }
  }

  function emit(name) {
    listeners.forEach(function(fn) {
      try { fn(name); } catch (e) { /* listener errors must not break saving */ }
    });
  }

  function set(raw) {
    const name = sanitize(raw);
    if (!isValid(name)) return null;
    try {
      localStorage.setItem(STORAGE_KEY, name);
      localStorage.setItem(PROMPTED_KEY, 'yes');
    } catch (e) { /* storage blocked: still return for in-memory use */ }
    emit(name);
    return name;
  }

  function onChange(fn) {
    if (typeof fn === 'function') listeners.push(fn);
  }

  function setError(message) {
    const el = utils.$('nicknameError');
    if (el) el.textContent = message || '';
  }

  function open(opts) {
    opts = opts || {};
    mode = opts.mode || 'prompt';
    pending = typeof opts.onDone === 'function' ? opts.onDone : null;
    skipHandler = typeof opts.onSkip === 'function' ? opts.onSkip : null;

    const modal = utils.$('nicknameModal');
    const input = utils.$('nicknameInput');
    const title = utils.$('nicknameTitle');
    const copy = utils.$('nicknameCopy');
    const saveBtn = utils.$('nicknameSaveBtn');
    const skipBtn = utils.$('nicknameSkipBtn');

    if (title) title.textContent = mode === 'edit' ? 'Edit your nickname' : 'What should we call you?';
    if (copy) copy.textContent = mode === 'edit'
      ? 'This is the name other students see on the weekly ranking.'
      : 'Pick a nickname for the weekly ranking. You can change it later.';
    if (saveBtn) saveBtn.innerHTML = mode === 'edit'
      ? '<i class="fas fa-check"></i> Save nickname'
      : '<i class="fas fa-play"></i> Save & continue';
    if (skipBtn) skipBtn.textContent = mode === 'edit' ? 'Cancel' : 'Skip for now';
    if (input) input.value = get();
    setError('');

    if (modal) modal.classList.add('show');
    if (input) {
      setTimeout(function() {
        try { input.focus(); } catch (e) { /* ignore */ }
      }, 60);
    }
  }

  function close() {
    const modal = utils.$('nicknameModal');
    if (modal) modal.classList.remove('show');
  }

  function accept() {
    const input = utils.$('nicknameInput');
    const raw = input ? input.value : '';
    const name = sanitize(raw);
    if (!isValid(name)) {
      setError('Use 2–20 characters: letters, numbers, spaces, . _ or -');
      return;
    }
    set(name);
    close();
    const cb = pending;
    pending = null;
    skipHandler = null;
    if (cb) cb(name);
  }

  function skip() {
    try { localStorage.setItem(PROMPTED_KEY, 'yes'); } catch (e) { /* ignore */ }
    close();
    const cb = skipHandler;
    pending = null;
    skipHandler = null;
    if (cb) cb();
  }

  function setup() {
    if (bound) return;
    bound = true;

    const saveBtn = utils.$('nicknameSaveBtn');
    const skipBtn = utils.$('nicknameSkipBtn');
    const input = utils.$('nicknameInput');
    const overlay = utils.$('nicknameModal');

    if (saveBtn) saveBtn.addEventListener('click', accept);
    if (skipBtn) skipBtn.addEventListener('click', skip);
    if (input) {
      input.addEventListener('input', function() { setError(''); });
      input.addEventListener('keydown', function(e) {
        if (e.key === 'Enter') {
          e.preventDefault();
          accept();
        }
      });
    }
    if (overlay) {
      overlay.addEventListener('click', function(e) {
        if (e.target === overlay) skip();
      });
    }
  }

  /**
   * Onboarding check: asks for a nickname the first time a student starts
   * a quiz. Skipping marks the prompt as seen so it does not nag again.
   */
  function ensure(callback) {
    const cb = typeof callback === 'function' ? callback : function() {};
    if (get()) { cb(); return; }
    let prompted = false;
    try { prompted = localStorage.getItem(PROMPTED_KEY) === 'yes'; } catch (e) { prompted = false; }
    if (prompted) { cb(); return; }
    open({ mode: 'prompt', onDone: function() { cb(); }, onSkip: function() { cb(); } });
  }

  function openEdit() {
    open({ mode: 'edit' });
  }

  return {
    sanitize: sanitize,
    isValid: isValid,
    get: get,
    set: set,
    onChange: onChange,
    setup: setup,
    ensure: ensure,
    openEdit: openEdit,
    hasPrompted: function() {
      try { return localStorage.getItem(PROMPTED_KEY) === 'yes'; } catch (e) { return false; }
    }
  };
})();

export default JAMB_NICKNAME;
