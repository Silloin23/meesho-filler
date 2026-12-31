// background/service-worker.js
// Minimal service worker. Handles draft persistence and tab messages.

import { STORAGE_KEYS } from '../shared/constants.js';

// ─── Draft handling ───────────────────────────────────────────────────────────

async function saveDraft(draftPayload) {
  return new Promise((resolve) => {
    chrome.storage.local.set(
      { [STORAGE_KEYS.DRAFT]: draftPayload },
      () => resolve(chrome.runtime.lastError ? false : true)
    );
  });
}

async function clearDraft() {
  return new Promise((resolve) => {
    chrome.storage.local.remove(STORAGE_KEYS.DRAFT, resolve);
  });
}

// ─── Message router ───────────────────────────────────────────────────────────

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const { type, payload } = message;

  if (type === 'SAVE_DRAFT') {
    saveDraft(payload).then((ok) => {
      if (sendResponse) sendResponse({ ok });
    });
    return true;
  }

  if (type === 'CLEAR_DRAFT') {
    clearDraft().then(() => {
      if (sendResponse) sendResponse({ ok: true });
    });
    return true;
  }

  // All other messages: just acknowledge
  return false;
});

// ─── Install handler ──────────────────────────────────────────────────────────

chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === 'install') {
    // Initialize storage schema version
    chrome.storage.local.set({ [STORAGE_KEYS.SCHEMA_VERSION]: 1 });
  }
});
