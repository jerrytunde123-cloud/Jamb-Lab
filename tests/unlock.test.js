/**
 * JAMB Quiz - unlock gate continue step.
 *
 * The Continue button opens the Telegram channel on the first tap and
 * starts the quiz when the user returns. A second tap starts immediately
 * if that return was not detected.
 */

import JAMB_UNLOCK from '../js/unlock.js';
import JAMB_UTILS from '../js/utils.js';

describe('unlock gate continue → Telegram', function() {
  beforeEach(function() {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('opens Telegram on the first tap, then continues on the next tap', function() {
    const openSpy = vi.spyOn(window, 'open').mockReturnValue({});

    expect(JAMB_UNLOCK.continueToTelegram()).toBe(true);
    expect(openSpy).toHaveBeenCalledWith('https://t.me/freewassceditto', '_blank');

    // The visit is remembered, so a second tap (return not detected) is
    // allowed to continue straight to the quiz.
    expect(JAMB_UNLOCK.continueToTelegram()).toBe(false);

    openSpy.mockRestore();
  });

  it('builds an eye-catching JAMB & WAEC invite that points back to this app', function() {
    const message = JAMB_UNLOCK.buildShareMessage();
    expect(message).toContain('JAMB');
    expect(message).toContain('WAEC');
    expect(message.toLowerCase()).toContain('mock exam');
    expect(message).toContain(window.location.origin);

    const url = JAMB_UNLOCK.buildShareUrl();
    expect(url.indexOf('https://wa.me/?text=')).toBe(0);
    expect(decodeURIComponent(url.slice('https://wa.me/?text='.length))).toBe(message);
  });

  it('shares via the WhatsApp app deep link first, falling back to the /share page with the same text', function() {
    vi.useFakeTimers();
    const ua = navigator.userAgent;
    Object.defineProperty(navigator, 'userAgent', {
      configurable: true,
      get: function() { return 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36'; }
    });
    const btn = document.createElement('button');
    btn.setAttribute('data-gate-share', 'yes');
    document.body.appendChild(btn);
    JAMB_UNLOCK.bindChannelButtons();
    const openSpy = vi.spyOn(window, 'open').mockReturnValue({});
    try {
      const appUrl = JAMB_UNLOCK.buildShareAppUrl();
      expect(appUrl.indexOf('whatsapp://send?text=')).toBe(0);
      expect(decodeURIComponent(appUrl.slice('whatsapp://send?text='.length))).toBe(JAMB_UNLOCK.buildShareMessage());

      btn.click();
      // Deep link attempted first — no browser fallback while the app prompt is open.
      expect(openSpy).not.toHaveBeenCalled();

      // User cancels the prompt: page stays visible, so our /share fallback
      // page opens (not wa.me, whose mobile landing page drops the text).
      vi.advanceTimersByTime(1300);
      expect(openSpy).toHaveBeenCalledTimes(1);
      const fallback = openSpy.mock.calls[0][0];
      expect(fallback).toBe(JAMB_UNLOCK.buildShareFallbackUrl());
      expect(fallback.indexOf('https://wa.me')).toBe(-1);
      expect(fallback.indexOf('/share?text=')).toBeGreaterThan(-1);
      expect(decodeURIComponent(fallback.split('/share?text=')[1]))
        .toBe(JAMB_UNLOCK.buildShareMessage());
    } finally {
      openSpy.mockRestore();
      btn.remove();
      Object.defineProperty(navigator, 'userAgent', { configurable: true, get: function() { return ua; } });
      vi.useRealTimers();
    }
  });

  it('keeps sharing optional: both channels alone unlock the gate', function() {
    expect(JAMB_UNLOCK.isFullyUnlocked()).toBe(false);

    JAMB_UTILS.markToday('ch1');
    expect(JAMB_UNLOCK.joinedCount()).toBe(1);
    expect(JAMB_UNLOCK.isFullyUnlocked()).toBe(false);

    JAMB_UTILS.markToday('ch2');
    expect(JAMB_UNLOCK.joinedCount()).toBe(2);
    expect(JAMB_UNLOCK.isFullyUnlocked()).toBe(true);
    // No share flag is required or consumed by the gate.
    expect(JAMB_UNLOCK.isFullyUnlocked()).toBe(true);
  });

  it('runs the continue handler when the user returns after joining both channels', function() {
    const openSpy = vi.spyOn(window, 'open').mockReturnValue({});
    const onContinue = vi.fn();
    JAMB_UNLOCK.setupContinueGate(onContinue);

    JAMB_UTILS.markToday('ch1');
    JAMB_UTILS.markToday('ch2');

    expect(JAMB_UNLOCK.continueToTelegram()).toBe(true);
    expect(onContinue).not.toHaveBeenCalled();

    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: function() { return 'visible'; }
    });
    document.dispatchEvent(new Event('visibilitychange'));

    expect(onContinue).toHaveBeenCalledTimes(1);

    // The pending visit is consumed exactly once.
    document.dispatchEvent(new Event('visibilitychange'));
    expect(onContinue).toHaveBeenCalledTimes(1);

    JAMB_UNLOCK.hideUnlockModal();
    openSpy.mockRestore();
  });
});
