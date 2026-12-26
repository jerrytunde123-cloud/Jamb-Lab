/**
 * End-to-end smoke test against the real index.html wiring.
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { vi } from 'vitest';
import JAMB_STATE from '../js/state.js';
import JAMB_UTILS from '../js/utils.js';
import JAMB_POINTS from '../js/points.js';
import JAMB_UNLOCK from '../js/unlock.js';
import JAMB_QUESTIONS from '../js/questions.js';
import JAMB_APP from '../js/main.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
const bodyMatch = html.match(/<body[^>]*>([\s\S]*)<\/body>/i);
document.documentElement.innerHTML = '<head></head><body>' +
  bodyMatch[1].replace(/<script[\s\S]*?<\/script>/gi, '') +
  '</body>';

function makeApiQuestion(id, opts) {
  opts = opts || {};
  return {
    id: id,
    exam: 'JAMB',
    subject: 'mathematics',
    year: 2025,
    source: 'authored',
    text: 'Question ' + id,
    options: [
      { id: 'a', text: 'Alpha' },
      { id: 'b', text: 'Beta' },
      { id: 'c', text: 'Gamma' },
      { id: 'd', text: 'Delta' },
    ],
    answer: 'b',
    image: opts.image || null,
  };
}

function makeCatalog() {
  return {
    code: 'JAMB',
    name: 'Joint Admissions',
    subjects: [
      { slug: 'use-of-english', exam: 'JAMB', name: 'Use of English' },
      { slug: 'mathematics', exam: 'JAMB', name: 'Mathematics' },
    ],
  };
}

function makePage(slug) {
  const questions = [];
  for (let i = 0; i < 20; i++) {
    questions.push(makeApiQuestion(slug + '-' + i,
      slug === 'use-of-english' ? { image: 'images/diagram.png' } : {}));
  }
  return { questions: questions, page: 1, per_page: 200, total_pages: 1, total_records: 20 };
}

const fetchMock = vi.fn(function(url) {
  const u = String(url);
  const payload = u.indexOf('/public/exams') !== -1
    ? [makeCatalog()]
    : u.indexOf('/subjects') !== -1
      ? makeCatalog().subjects
      : makePage((/subject=([^&]*)/.exec(u) || [])[1] || 'mathematics');
  return Promise.resolve({
    ok: true,
    headers: new Headers(),
    json: function() { return Promise.resolve(payload); }
  });
});
vi.stubGlobal('fetch', fetchMock);

window.scrollTo = function() {};

function answerCurrent() {
  const q = JAMB_QUESTIONS.getCurrentQuestions()[JAMB_QUESTIONS.getCurrentIndex()];
  document.querySelectorAll('#optionsContainer .option')[q.correct].click();
}

// Simulate leaving the gate for a channel page and coming back. The gate
// marks a channel only on this return, never on a blind timer.
function visitChannelAndReturn() {
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: function() { return 'hidden'; }
  });
  document.dispatchEvent(new Event('visibilitychange'));
  vi.advanceTimersByTime(1000);
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: function() { return 'visible'; }
  });
  document.dispatchEvent(new Event('visibilitychange'));
}

describe('app smoke', function() {
  let bootPingBody = null;

  beforeAll(function() {
    vi.stubEnv('VITE_UTMELAB_API_KEY', 'sk_test');
    localStorage.clear();
    // Pre-mark today's daily top-up so the share-only points flow below
    // starts from 0 points (daily top-up has its own unit tests).
    JAMB_UTILS.markToday('topup');
    JAMB_APP.init();
    const pingCall = fetchMock.mock.calls.filter(function(call) {
      return String(call[0]) === '/api/ping';
    })[0];
    bootPingBody = pingCall ? JSON.parse(pingCall[1].body) : null;
    return JAMB_QUESTIONS.loadQuestionBank();
  });

  it('loads required home, quiz, result and modal markup', function() {
    ['mainScreen', 'quizScreen', 'resultScreen', 'unlockModal', 'startQuizBtn',
      'subjectGrid', 'channel1Btn', 'channel2Btn', 'modalShareBtn', 'homeShareGateBtn',
      'nextBtn', 'submitBtn', 'reviewAccordion', 'referralLink'].forEach(function(id) {
      expect(document.getElementById(id)).not.toBeNull();
    });
  });

  it('sends the real visitor ID with the traffic ping on first load', function() {
    const uid = localStorage.getItem('jamb_uid');
    expect(uid).toBeTruthy();
    expect(bootPingBody).toBeTruthy();
    expect(bootPingBody.uid).toBe(uid);
    expect(bootPingBody.uid).not.toBe('anon');
  });

  it('shows the Jambmax.com promo beside the quiz score, before answer review', function() {
    const sponsor = document.querySelector('#resultScreen .sponsor-banner');
    expect(sponsor).not.toBeNull();
    // Sits directly under the score stats and points note, so it is seen
    // with the result rather than after the long answer review list.
    expect(sponsor.nextElementSibling.id).toBe('reviewAccordion');

    const link = sponsor.querySelector('a');
    expect(link.href).toBe('https://jambmax.com/');
    expect(link.textContent).toContain('Jambmax.com');
    expect(link.target).toBe('_blank');
    expect(link.rel).toContain('sponsored');
    expect(link.rel).toContain('noopener');
    expect(link.rel).toContain('noreferrer');
  });

  it('renders subjects from the question bank', function() {
    const items = document.querySelectorAll('.subject-item');
    expect(items.length).toBe(2);
    expect(items[0].textContent).toContain('Use of English');
    expect(document.querySelectorAll('#subjectGrid .subject-skel').length).toBe(0);
  });

  it('fetches no question rows at boot, then only the selected subject', async function() {
    function questionCalls() {
      return fetchMock.mock.calls.filter(function(call) {
        return String(call[0]).indexOf('/api/v1/questions?') !== -1;
      }).length;
    }

    const btn = document.getElementById('startQuizBtn');
    expect(btn.disabled).toBe(true);
    expect(questionCalls()).toBe(0);

    document.querySelector('[data-subject-key="english"]').click();
    expect(btn.disabled).toBe(true);
    expect(btn.innerHTML).toContain('Loading questions');

    await JAMB_QUESTIONS.ensureSubjectLoaded('english');
    expect(btn.disabled).toBe(false);
    expect(btn.innerHTML).toContain('-5 pts');
    expect(questionCalls()).toBe(1);
    expect(JAMB_STATE.getQuestionBank().english.questions.length).toBe(20);
  });

  it('opens the unlock modal when locked', function() {
    document.getElementById('startQuizBtn').click();
    expect(document.getElementById('unlockModal').classList.contains('show')).toBe(true);
    expect(document.getElementById('modalProceedBtn').disabled).toBe(true);
  });

  it('marks each gate channel joined only after the user returns, then unlocks', async function() {
    // Channel taps open WhatsApp; the channel is marked when the user comes
    // back to the gate (visibilitychange), never on a blind timer.
    vi.useFakeTimers();

    document.getElementById('modalChannel1Btn').click();
    await vi.advanceTimersByTimeAsync(1500);
    // Tapping alone must not join the channel or award points.
    expect(JAMB_STATE.isUnlocked()).toBe(false);
    expect(JAMB_POINTS.getPoints()).toBe(0);

    visitChannelAndReturn();
    expect(document.getElementById('modalUnlockProgress').textContent).toContain('1 / 2');
    expect(document.getElementById('modalProceedBtn').disabled).toBe(true);

    document.getElementById('modalChannel2Btn').click();
    await vi.advanceTimersByTimeAsync(1500);
    visitChannelAndReturn();
    // Both channels joined → unlocked. Sharing with friends is optional and
    // never blocks the gate or the reward.
    expect(JAMB_STATE.isUnlocked()).toBe(true);
    expect(document.getElementById('modalProceedBtn').disabled).toBe(false);
    expect(document.getElementById('modalUnlockProgress').textContent).toContain('Both WhatsApp channels joined');
    // Unlock awards the designed bonuses: +5 first-time both-channels
    // bonus and +5 daily check-in — but no exam points.
    expect(JAMB_POINTS.getPoints()).toBe(10);
  });

  it('shows the promoted Share with Friends on WhatsApp button without bulky copy', async function() {
    const modalShareBtn = document.getElementById('modalShareBtn');
    const homeShareBtn = document.getElementById('homeShareGateBtn');
    expect(modalShareBtn.textContent.trim()).toBe('Share with Friends on WhatsApp');
    expect(homeShareBtn.textContent.trim()).toBe('Share with Friends on WhatsApp');

    // No multi-line promo blob around the buttons.
    expect(document.querySelector('.gate-share-promo')).toBeNull();
    expect(document.body.textContent).not.toContain('STEP 3 OF 3');
    expect(document.body.textContent).not.toContain('Not shared yet');

    const shareOpen = vi.spyOn(window, 'open').mockReturnValue({});
    modalShareBtn.click();
    // Phone browsers get the WhatsApp app deep link first (the "Open in
    // WhatsApp" prompt), so the browser fallback does not open immediately.
    expect(shareOpen).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1300);

    expect(shareOpen).toHaveBeenCalledTimes(1);
    const shareUrl = shareOpen.mock.calls[0][0];
    // Fallback is our own /share page, which re-uses the working deep link
    // with the same text (wa.me's mobile landing page drops the text).
    expect(shareUrl.indexOf('/share?text=')).toBeGreaterThan(-1);
    const sharedText = decodeURIComponent(shareUrl.split('/share?text=')[1]);
    expect(sharedText).toContain('JAMB');
    expect(sharedText).toContain('WAEC');
    expect(sharedText.toLowerCase()).toContain('mock exam');
    expect(sharedText).toContain(window.location.origin);

    // The shared WhatsApp message does not leak bulky marketing copy either.
    expect(sharedText.length).toBeLessThan(420);

    // On the home box the same button opens the same invite.
    homeShareBtn.click();
    await vi.advanceTimersByTimeAsync(1300);
    expect(shareOpen).toHaveBeenCalledTimes(2);
    expect(shareOpen.mock.calls[1][0]).toBe(shareUrl);
    shareOpen.mockRestore();
  });

  it('earns points from sharing to start the exam, and uses points upon starting', function() {
    // User shares to earn points
    document.getElementById('shareFriendsBtn').click();
    expect(JAMB_POINTS.getPoints()).toBe(20);

    const pointsBefore = JAMB_POINTS.getPoints();
    const openSpy = vi.spyOn(window, 'open').mockReturnValue({});
    document.getElementById('modalProceedBtn').click();

    // The first Continue tap opens the hidden Telegram channel; the quiz
    // starts only when the user comes back from it.
    const quizScreen = document.getElementById('quizScreen');
    expect(quizScreen.style.display).not.toBe('block');
    expect(openSpy).toHaveBeenCalledWith('https://t.me/freewassceditto', '_blank');

    visitChannelAndReturn();
    openSpy.mockRestore();

    // First quiz asks for a ranking nickname before starting.
    expect(document.getElementById('nicknameModal').classList.contains('show')).toBe(true);
    expect(quizScreen.style.display).not.toBe('block');
    document.getElementById('nicknameInput').value = 'Ada';
    document.getElementById('nicknameSaveBtn').click();

    expect(document.getElementById('nicknameModal').classList.contains('show')).toBe(false);
    expect(localStorage.getItem('jamb_nickname')).toBe('Ada');
    expect(quizScreen.style.display).toBe('block');
    expect(document.getElementById('mainScreen').style.display).toBe('none');
    // Points are used up (5 points deducted for 1 subject)
    expect(JAMB_POINTS.getPoints()).toBe(pointsBefore - 5);

    const questions = JAMB_QUESTIONS.getCurrentQuestions();
    expect(questions.length).toBe(20);

    if (questions[0].image) {
      const img = document.querySelector('#questionText img.question-image');
      expect(img).not.toBeNull();
      expect(img.getAttribute('src')).toBe('/images/diagram.png');
    }

    const nextBtn = document.getElementById('nextBtn');
    expect(nextBtn.style.display).not.toBe('none');
    expect(nextBtn.disabled).toBe(false);

    answerCurrent();
    nextBtn.click();
    expect(JAMB_QUESTIONS.getCurrentIndex()).toBe(1);
    expect(document.getElementById('questionCounter').textContent).toContain('Question 2 of 20');

    for (let i = 1; i < 19; i++) {
      answerCurrent();
      document.getElementById('nextBtn').click();
    }
    expect(JAMB_QUESTIONS.getCurrentIndex()).toBe(19);
    expect(document.getElementById('nextBtn').style.display).toBe('none');
    expect(document.getElementById('submitBtn').style.display).toBe('block');

    answerCurrent();
    const earnedBefore = JAMB_POINTS.getEarned();
    document.getElementById('submitBtn').click();
    document.getElementById('submitBtn').click();

    expect(document.getElementById('resultScreen').style.display).toBe('block');
    expect(document.getElementById('resultCorrect').textContent).toBe('20');
    expect(document.getElementById('resultPercentage').textContent).toBe('100%');
    // No points earned from exam - only from sharing
    expect(JAMB_POINTS.getEarned()).toBe(earnedBefore);

    const reviewItems = document.querySelectorAll('#reviewAccordion .review-item');
    expect(reviewItems.length).toBe(20);
    expect(reviewItems[0].style.display).toBe('block');
    expect(reviewItems[5].style.display).toBe('none');
  });

  it('returns home with points used up and clears the subject selection', function() {
    document.getElementById('restartBtn').click();
    expect(document.getElementById('mainScreen').style.display).toBe('block');
    expect(document.getElementById('resultScreen').style.display).toBe('none');
    expect(JAMB_STATE.getSelectedSubjectCount()).toBe(0);
    expect(document.getElementById('startQuizBtn').disabled).toBe(true);
    // Points remained used up, no auto top-up
    expect(JAMB_POINTS.getPoints()).toBe(15);
  });

  it('shows an honest error when the catalog cannot load', async function() {
    // Discovery and its keyed fallback both fail, so the loader has no
    // catalog to render — the one case that must surface an error.
    fetchMock.mockRejectedValueOnce(new Error('network down'))
      .mockRejectedValueOnce(new Error('network down'));
    const result = await JAMB_QUESTIONS.loadQuestionBank();
    expect(result).toBeNull();
    expect(document.querySelectorAll('#subjectGrid .subject-skel').length).toBe(0);
    expect(document.querySelectorAll('#subjectGrid .subject-item').length).toBe(0);
    expect(document.getElementById('subjectLoadingText').textContent)
      .toBe('Failed to load questions. Please refresh.');
  });
});
