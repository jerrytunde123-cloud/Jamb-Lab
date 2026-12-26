/**
 * Admin auth helpers + shared utilities for admin pages
 */

const ADMIN = (function() {
  'use strict';

  let toastTimer = null;

  function showToast(message, color) {
    const t = document.getElementById('toast');
    const m = document.getElementById('toastMsg');
    if (!t || !m) return;
    t.className = 'toast show ' + (color || '');
    m.textContent = message;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.className = 'toast ' + (color || ''); }, 3000);
  }

  const LOGIN_URL = '/admin/login';

  async function readJson(r) {
    try {
      const data = await r.json();
      if (data && typeof data === 'object') return data;
    } catch (e) { /* non-JSON error page (404/500/proxy) */ }
    return { success: false, message: 'Request failed (' + r.status + ')' };
  }

  async function apiGet(path) {
    try {
      const r = await fetch(path, { credentials: 'same-origin' });
      if (r.status === 401) { window.location.href = LOGIN_URL; return null; }
      return await readJson(r);
    } catch (e) {
      return { success: false, message: 'Network error' };
    }
  }

  async function apiPost(path, body) {
    try {
      const r = await fetch(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(body || {})
      });
      if (r.status === 401) { window.location.href = LOGIN_URL; return null; }
      return await readJson(r);
    } catch (e) {
      return { success: false, message: 'Network error' };
    }
  }

  async function apiDelete(path) {
    try {
      const r = await fetch(path, { method: 'DELETE', credentials: 'same-origin' });
      if (r.status === 401) { window.location.href = LOGIN_URL; return null; }
      return await readJson(r);
    } catch (e) {
      return { success: false, message: 'Network error' };
    }
  }

  async function requireLogin() {
    try {
      const r = await fetch('/api/admin/verify', { credentials: 'same-origin' });
      if (r.ok) {
        const d = await r.json();
        if (d && d.valid) return true;
      }
    } catch (e) { /* fall through to login */ }
    window.location.href = LOGIN_URL;
    return false;
  }

  async function logout() {
    try {
      await fetch('/api/admin/logout', { method: 'POST', credentials: 'same-origin' });
    } catch (e) { /* clear locally anyway */ }
    window.location.href = LOGIN_URL;
  }

  function copyText(text) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      return navigator.clipboard.writeText(text);
    }
    return new Promise((resolve, reject) => {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand('copy');
        document.body.removeChild(ta);
        if (ok) resolve(); else reject(new Error('copy failed'));
      } catch (e) { reject(e); }
    });
  }

  function formatDate(ts) {
    if (!ts) return '—';
    const d = new Date(ts);
    return d.toLocaleString();
  }

  function formatDateShort(dateStr) {
    if (!dateStr) return '—';
    const d = new Date(dateStr + 'T00:00:00');
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }

  function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, (s) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[s]));
  }

  function renderSidebar(active) {
    const links = [
      { href: '/admin', icon: 'fa-chart-line', label: 'Dashboard', key: 'dashboard' },
      { href: '/admin/share', icon: 'fa-share-alt', label: 'Share Links', key: 'share' },
      { href: '/admin/questions', icon: 'fa-book', label: 'Questions', key: 'questions' },
      { href: '/admin/pins', icon: 'fa-key', label: 'PINs', key: 'pins' },
      { href: '/admin/tasks', icon: 'fa-tasks', label: 'Tasks', key: 'tasks' },
      { href: '/admin/users', icon: 'fa-users', label: 'Users', key: 'users' }
    ];
    const html = links.map((l) =>
      '<a class="side-link ' + (l.key === active ? 'active' : '') + '" href="' + l.href + '">' +
      '<i class="fas ' + l.icon + '"></i><span>' + l.label + '</span></a>'
    ).join('');
    return html;
  }

  return {
    showToast,
    apiGet,
    apiPost,
    apiDelete,
    requireLogin,
    logout,
    formatDate,
    formatDateShort,
    escapeHtml,
    renderSidebar,
    copyText,
    LOGIN_URL
  };
})();
