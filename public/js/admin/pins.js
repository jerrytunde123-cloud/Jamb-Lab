/**
 * PIN manager — admin UI backed by Jamb-Lab (source of truth)
 */

let pins = {};

document.addEventListener('DOMContentLoaded', async function() {
  if (!(await ADMIN.requireLogin())) return;

  document.getElementById('sideLinks').innerHTML = ADMIN.renderSidebar('pins');
  document.getElementById('logoutBtn').addEventListener('click', ADMIN.logout);
  document.getElementById('genBtn').addEventListener('click', generatePins);
  document.getElementById('saveBtn').addEventListener('click', loadPins);

  await loadPins();
});

async function loadPins() {
  const saveBtn = document.getElementById('saveBtn');
  if (saveBtn) {
    saveBtn.disabled = true;
    saveBtn.innerHTML = '<span class="spinner"></span> Loading…';
  }
  const data = await ADMIN.apiGet('/api/admin/pins');
  if (saveBtn) {
    saveBtn.disabled = false;
    saveBtn.innerHTML = '<i class="fas fa-sync-alt"></i> Refresh';
  }
  if (data && data.success) {
    pins = data.pins || {};
    renderPins();
  } else if (data && data.message) {
    ADMIN.showToast(data.message, 'red');
  }
}

function renderPins() {
  const entries = Object.entries(pins);
  const used = entries.filter(([_, p]) => p.used).length;
  const unused = entries.length - used;

  const stats = document.getElementById('pinStats');
  if (stats) stats.textContent = entries.length + ' total · ' + unused + ' unused · ' + used + ' used';

  const list = document.getElementById('pinList');
  if (!list) return;
  if (!entries.length) {
    list.innerHTML = '<div class="empty-state"><i class="fas fa-key"></i><br>No PINs yet. Use the form above to generate.</div>';
    return;
  }

  // Sort newest first
  entries.sort((a, b) => (b[1].createdAt || 0) - (a[1].createdAt || 0));

  list.innerHTML = '<div class="table-wrap"><table><thead><tr><th>Code</th><th>Points</th><th>Status</th><th>Used By</th><th>Used At</th><th style="text-align:right;">Actions</th></tr></thead><tbody>' +
    entries.map(([code, info]) =>
      '<tr>' +
      '<td class="mono">' + ADMIN.escapeHtml(code) + '</td>' +
      '<td><strong>' + (info.points || 0) + '</strong></td>' +
      '<td>' + (info.used ? '<span class="pill pill-red">Used</span>' : '<span class="pill pill-green">Available</span>') + '</td>' +
      '<td>' + (info.usedBy ? '<span class="mono">' + ADMIN.escapeHtml(info.usedBy) + '</span>' : '—') + '</td>' +
      '<td>' + (info.usedAt ? ADMIN.formatDate(info.usedAt) : '—') + '</td>' +
      '<td style="text-align:right;white-space:nowrap;">' +
      '<button class="btn btn-muted btn-sm" onclick="copyPin(\'' + code.replace(/'/g, "\\'") + '\')"><i class="fas fa-copy"></i></button> ' +
      (info.used ? '<button class="btn btn-warning btn-sm" onclick="resetPin(\'' + code.replace(/'/g, "\\'") + '\')"><i class="fas fa-undo"></i></button> ' : '') +
      '<button class="btn btn-danger btn-sm" onclick="deletePin(\'' + code.replace(/'/g, "\\'") + '\')"><i class="fas fa-trash"></i></button>' +
      '</td></tr>'
    ).join('') + '</tbody></table></div>';
}

window.copyPin = function(code) {
  ADMIN.copyText(code).then(() => ADMIN.showToast('Copied: ' + code, 'green')).catch(() => {
    ADMIN.showToast('Copy failed', 'red');
  });
};

window.resetPin = async function(code) {
  if (!confirm('Reset PIN "' + code + '" to unused?')) return;
  const res = await ADMIN.apiPost('/api/admin/pins', { action: 'reset', code });
  if (res && res.success) {
    pins = res.pins || pins;
    renderPins();
    ADMIN.showToast('PIN reset', 'green');
  } else {
    ADMIN.showToast((res && res.message) || 'Reset failed', 'red');
  }
};

window.deletePin = async function(code) {
  if (!confirm('Delete PIN "' + code + '"?')) return;
  const res = await ADMIN.apiPost('/api/admin/pins', { action: 'delete', code });
  if (res && res.success) {
    pins = res.pins || pins;
    renderPins();
    ADMIN.showToast('PIN deleted', 'green');
  } else {
    ADMIN.showToast((res && res.message) || 'Delete failed', 'red');
  }
};

async function generatePins() {
  const points = parseInt(document.getElementById('pinPoints').value, 10);
  const count = Math.min(parseInt(document.getElementById('pinCount').value, 10), 500);
  const prefix = (document.getElementById('pinPrefix').value || 'JAMB').toUpperCase();

  if (!points || points < 1) { ADMIN.showToast('Invalid points', 'red'); return; }
  if (!count || count < 1) { ADMIN.showToast('Invalid quantity', 'red'); return; }

  const btn = document.getElementById('genBtn');
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner"></span> Generating…';
  }

  const res = await ADMIN.apiPost('/api/admin/pins', {
    action: 'generate',
    points,
    count,
    prefix
  });

  if (btn) {
    btn.disabled = false;
    btn.innerHTML = '<i class="fas fa-plus"></i> Generate';
  }

  if (res && res.success) {
    pins = res.pins || pins;
    renderPins();
    ADMIN.showToast('Generated ' + (res.created || 0) + ' PIN(s)', 'green');
  } else {
    ADMIN.showToast((res && res.message) || 'Generate failed', 'red');
  }
}
