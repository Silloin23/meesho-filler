'use strict';

const STORAGE_KEYS = { TEMPLATES: 'mca_templates', DRAFT: 'mca_draft', SCHEMA_VERSION: 'mca_schema_version' };

let toastTimer;
function showToast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.classList.remove('show'); }, 2500);
}

document.getElementById('btnExportAll').addEventListener('click', () => {
  chrome.storage.local.get(STORAGE_KEYS.TEMPLATES, (items) => {
    const root = items[STORAGE_KEYS.TEMPLATES] || { schemaVersion: 1, templates: [] };
    const blob = new Blob([JSON.stringify(root, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'meesho-templates-' + new Date().toISOString().slice(0, 10) + '.json';
    a.click(); URL.revokeObjectURL(url);
    showToast('Exported.');
  });
});

document.getElementById('btnClearAll').addEventListener('click', () => {
  if (!confirm('Delete ALL templates and drafts? This cannot be undone.')) return;
  chrome.storage.local.remove([STORAGE_KEYS.TEMPLATES, STORAGE_KEYS.DRAFT], () => {
    showToast('All data cleared.');
  });
});

// Display version
const manifest = chrome.runtime.getManifest();
document.getElementById('versionInfo').textContent = 'Extension version: ' + manifest.version;
