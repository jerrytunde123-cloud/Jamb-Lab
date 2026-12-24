/**
 * Subject share links — pick a subject and copy/blast its quiz link.
 * Link format: <origin>/?subject=<subjectKey>
 */

let subjects = [];

const FALLBACK_SUBJECTS = [
  { key: 'english', name: 'Use of English', icon: 'fa-font' },
  { key: 'mathematics', name: 'Mathematics', icon: 'fa-calculator' },
  { key: 'physics', name: 'Physics', icon: 'fa-atom' },
  { key: 'chemistry', name: 'Chemistry', icon: 'fa-flask' },
  { key: 'biology', name: 'Biology', icon: 'fa-dna' },
  { key: 'economics', name: 'Economics', icon: 'fa-chart-line' },
  { key: 'government', name: 'Government', icon: 'fa-gavel' },
  { key: 'literature', name: 'Literature in English', icon: 'fa-feather-alt' },
  { key: 'crs', name: 'Christian Religious Studies', icon: 'fa-bible' },
  { key: 'geography', name: 'Geography', icon: 'fa-globe-africa' },
  { key: 'commerce', name: 'Commerce', icon: 'fa-store' },
  { key: 'financialAccounting', name: 'Financial Accounting', icon: 'fa-coins' },
  { key: 'agriculturalScience', name: 'Agricultural Science', icon: 'fa-leaf' },
  { key: 'arabic', name: 'Arabic', icon: 'fa-language' },
  { key: 'computerStudies', name: 'Computer Studies', icon: 'fa-laptop-code' },
  { key: 'fineArts', name: 'Fine Arts', icon: 'fa-palette' },
  { key: 'french', name: 'French', icon: 'fa-language' },
  { key: 'hausa', name: 'Hausa', icon: 'fa-language' },
  { key: 'history', name: 'History', icon: 'fa-landmark' },
  { key: 'homeEconomics', name: 'Home Economics', icon: 'fa-home' },
  { key: 'igbo', name: 'Igbo', icon: 'fa-language' },
  { key: 'irk', name: 'Islamic Religious Studies', icon: 'fa-moon' },
  { key: 'music', name: 'Music', icon: 'fa-music' },
  { key: 'physicalEducation', name: 'Physical Education', icon: 'fa-running' },
  { key: 'yoruba', name: 'Yoruba', icon: 'fa-language' }
];

document.addEventListener('DOMContentLoaded', async function() {
  if (!(await ADMIN.requireLogin())) return;

  document.getElementById('sideLinks').innerHTML = ADMIN.renderSidebar('share');
  document.getElementById('logoutBtn').addEventListener('click', ADMIN.logout);
  document.getElementById('filterBox').addEventListener('input', renderList);

  subjects = FALLBACK_SUBJECTS.slice();
  renderList();

  // Prefer the live catalog's display names when reachable.
  try {
    const res = await fetch('https://api.jambmax.com/api/v1/public/exams');
    if (res.ok) {
      const data = await res.json();
      const exams = Array.isArray(data) ? data : (data && data.exams);
      const jamb = (exams || []).filter(function(e) { return e && e.code === 'JAMB'; })[0];
      const list = jamb && Array.isArray(jamb.subjects) ? jamb.subjects : [];
      const bySlug = {};
      list.forEach(function(s) { if (s && s.slug) bySlug[s.slug] = s.name; });
      // API slugs used by the live app (see js/subject-map.js).
      const slugs = {
        english: 'use-of-english', mathematics: 'mathematics', physics: 'physics',
        chemistry: 'chemistry', biology: 'biology', economics: 'economics',
        government: 'government', literature: 'literature-in-english',
        crs: 'christian-religious-studies', geography: 'geography', commerce: 'commerce',
        financialAccounting: 'principles-of-accounts', agriculturalScience: 'agricultural-science',
        arabic: 'arabic', computerStudies: 'computer-studies', fineArts: 'art',
        french: 'french', hausa: 'hausa', history: 'history', homeEconomics: 'home-economics',
        igbo: 'igbo', irk: 'islamic-religious-studies', music: 'music',
        physicalEducation: 'physical-education', yoruba: 'yoruba'
      };
      subjects = FALLBACK_SUBJECTS.map(function(s) {
        return {
          key: s.key,
          name: bySlug[slugs[s.key]] || s.name,
          icon: s.icon
        };
      });
      renderList();
    }
  } catch (e) { /* keep the fallback list */ }
});

function shareUrl(subject) {
  return window.location.origin + '/?subject=' + encodeURIComponent(subject.key);
}

function renderList() {
  const listEl = document.getElementById('shareList');
  if (!listEl) return;
  const box = document.getElementById('filterBox');
  const q = box ? box.value.trim().toLowerCase() : '';
  const filtered = subjects.filter(function(s) {
    return !q || s.name.toLowerCase().includes(q) || s.key.toLowerCase().includes(q);
  });

  const countEl = document.getElementById('subjectCount');
  if (countEl) countEl.textContent = filtered.length + ' of ' + subjects.length + ' subjects';

  if (!filtered.length) {
    listEl.innerHTML = '<div class="empty-state"><i class="fas fa-search"></i><br>No subjects match that filter.</div>';
    return;
  }

  listEl.innerHTML = '<div style="display:grid;gap:10px;">' + filtered.map(function(s) {
    const url = shareUrl(s);
    const text = '🔥 Practice JAMB ' + s.name + ' on JambLab!\n\nTake the quiz here 👉 ' + url;
    const wa = 'https://wa.me/?text=' + encodeURIComponent(text);
    const tg = 'https://t.me/share/url?url=' + encodeURIComponent(url) + '&text=' + encodeURIComponent(text.replace(url, '').trim());
    return '<div style="display:flex;align-items:center;justify-content:space-between;gap:12px;background:#f8fbfd;border:1px solid #e6eff5;border-radius:14px;padding:12px 14px;flex-wrap:wrap;">' +
      '<div style="display:flex;align-items:center;gap:12px;min-width:200px;flex:1;">' +
        '<div style="width:38px;height:38px;border-radius:10px;background:linear-gradient(135deg,#1a5f7a,#2a7f9f);color:#fff;display:grid;place-items:center;flex-shrink:0;"><i class="fas ' + s.icon + '"></i></div>' +
        '<div style="min-width:0;">' +
          '<div style="font-weight:700;font-size:0.9rem;color:#0b2b40;">' + ADMIN.escapeHtml(s.name) + '</div>' +
          '<div style="font-size:0.72rem;color:#6f8b9c;word-break:break-all;">' + ADMIN.escapeHtml(url) + '</div>' +
        '</div>' +
      '</div>' +
      '<div style="display:flex;gap:6px;flex-wrap:wrap;flex-shrink:0;">' +
        '<button type="button" class="btn btn-muted btn-sm" onclick="copyLink(\'' + ADMIN.escapeHtml(s.key) + '\')"><i class="fas fa-copy"></i> Copy</button>' +
        '<a class="btn btn-success btn-sm" href="' + wa + '" target="_blank" rel="noopener noreferrer"><i class="fab fa-whatsapp"></i> WhatsApp</a>' +
        '<a class="btn btn-sm" style="background:#229ed9;" href="' + tg + '" target="_blank" rel="noopener noreferrer"><i class="fab fa-telegram"></i> Telegram</a>' +
      '</div>' +
    '</div>';
  }).join('') + '</div>';
}

window.copyLink = function(key) {
  const subject = subjects.filter(function(s) { return s.key === key; })[0];
  if (!subject) return;
  const url = shareUrl(subject);
  ADMIN.copyText(url).then(function() {
    ADMIN.showToast('Link copied: ' + subject.name, 'green');
  }).catch(function() {
    window.prompt('Copy this link:', url);
  });
};
