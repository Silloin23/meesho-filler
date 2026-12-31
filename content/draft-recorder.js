// content/draft-recorder.js
// Listens to supported field changes and records them as a draft in chrome.storage.local.
// Automatic remembering is separate from permanently saving a named template.

import { normalizeLabel, lookupFieldKey, getAccessibleLabel } from './field-matcher.js';
import { DEBOUNCE_MS } from '../shared/constants.js';

let draft = {};
let debounceTimer = null;
let attachedElements = new WeakSet();
let observerActive = false;

// ─── Draft persistence ────────────────────────────────────────────────────────

function flushDraft() {
  chrome.runtime.sendMessage({
    type: 'SAVE_DRAFT',
    payload: { fields: draft, updatedAt: new Date().toISOString() },
  }, () => {
    if (chrome.runtime.lastError) {
      // popup may be closed, ignore
    }
  });
}

function scheduleSave() {
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(flushDraft, DEBOUNCE_MS);
}

// ─── Event handler ────────────────────────────────────────────────────────────

function onFieldChange(event) {
  const el = event.target;
  const rawLabel = getAccessibleLabel(el);
  if (!rawLabel) return;

  const normalized = normalizeLabel(rawLabel);
  const match = lookupFieldKey(normalized);
  if (!match) return;

  const value = el.value !== undefined ? el.value : el.textContent;

  // Store under the field key
  draft[match.fieldKey] = value;
  scheduleSave();

  // Notify popup of status
  chrome.runtime.sendMessage({ type: 'DRAFT_STATUS', payload: 'Draft saved locally.' }, () => {
    if (chrome.runtime.lastError) {/* popup closed */}
  });
}

// ─── Attachment ───────────────────────────────────────────────────────────────

function attachListeners() {
  const inputs = document.querySelectorAll(
    'input:not([type="hidden"]):not([type="password"]):not([type="submit"]):not([type="button"]), textarea, select, [role="combobox"]'
  );

  for (const el of inputs) {
    if (attachedElements.has(el)) continue;
    const rawLabel = getAccessibleLabel(el);
    if (!rawLabel) continue;
    const normalized = normalizeLabel(rawLabel);
    if (!lookupFieldKey(normalized)) continue;

    el.addEventListener('input', onFieldChange);
    el.addEventListener('change', onFieldChange);
    attachedElements.add(el);
  }
}

// ─── MutationObserver (for dynamic forms) ────────────────────────────────────

let mutationObserver = null;

export function startDraftRecorder() {
  if (observerActive) return; // prevent duplicate initialization
  observerActive = true;

  // Initial attachment
  attachListeners();

  // Watch for new elements added to the page
  mutationObserver = new MutationObserver(() => {
    // Re-attach only to newly added nodes; WeakSet prevents duplicates
    attachListeners();
  });

  mutationObserver.observe(document.body, { childList: true, subtree: true });
}

export function stopDraftRecorder() {
  if (mutationObserver) {
    mutationObserver.disconnect();
    mutationObserver = null;
  }
  clearTimeout(debounceTimer);
  observerActive = false;
  attachedElements = new WeakSet();
}

export function clearLocalDraft() {
  draft = {};
  clearTimeout(debounceTimer);
  chrome.runtime.sendMessage({ type: 'CLEAR_DRAFT' }, () => {
    if (chrome.runtime.lastError) {/* ignore */}
  });
}

export function getCurrentDraft() {
  return { ...draft };
}
