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
