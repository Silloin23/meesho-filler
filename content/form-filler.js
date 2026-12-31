// content/form-filler.js
// React-compatible form filling: handles text inputs, textareas, selects, and custom dropdowns.

import { detectFields, detectSizeRows, normalizeLabel, getAccessibleLabel } from './field-matcher.js';
import { matchAllSizeRows } from '../shared/size-matcher.js';
import { FIELD_REGISTRY } from '../shared/constants.js';

// ─── React-compatible value setting ───────────────────────────────────────────

/**
 * Set a value on a native or React-controlled input/textarea.
 * Dispatches native input + change events that React's synthetic event system
 * will capture via the nativeInputValueSetter override trick.
 * @param {HTMLInputElement|HTMLTextAreaElement} el
 * @param {string} value
 */
export function setNativeValue(el, value) {
  if (!el) return;
  const valStr = String(value ?? '');

  if (el.isContentEditable || el.getAttribute?.('contenteditable') === 'true') {
    el.focus?.();
    el.textContent = valStr;
    try {
      el.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, composed: true, cancelable: true, data: valStr, inputType: 'insertText' }));
    } catch (_) {
      el.dispatchEvent(new Event('beforeinput', { bubbles: true, composed: true, cancelable: true }));
    }
    el.dispatchEvent(new Event('input', { bubbles: true, composed: true, cancelable: true }));
    el.dispatchEvent(new Event('change', { bubbles: true, composed: true, cancelable: true }));
    el.blur?.();
    return;
  }

  const proto = el.tagName === 'TEXTAREA'
    ? (window.HTMLTextAreaElement?.prototype || HTMLTextAreaElement.prototype)
    : el.tagName === 'SELECT'
      ? (window.HTMLSelectElement?.prototype || HTMLSelectElement.prototype)
      : (window.HTMLInputElement?.prototype || HTMLInputElement.prototype);

  const nativeInputValueSetter = Object.getOwnPropertyDescriptor(
    proto,
    'value'
  )?.set;

  el.focus?.();

  if (el._valueTracker) {
    try {
      el._valueTracker.setValue('__mca_reset__' + Date.now());
    } catch (_) {}
  }

  if (nativeInputValueSetter) {
    nativeInputValueSetter.call(el, valStr);
  } else {
    el.value = valStr;
  }

  try {
    el.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, composed: true, cancelable: true, data: valStr, inputType: 'insertText' }));
  } catch (_) {
    el.dispatchEvent(new Event('beforeinput', { bubbles: true, composed: true, cancelable: true }));
  }
  el.dispatchEvent(new Event('input', { bubbles: true, composed: true, cancelable: true }));
  el.dispatchEvent(new Event('change', { bubbles: true, composed: true, cancelable: true }));
  el.blur?.();
}

// ─── Custom dropdown filling (Meesho React components) ────────────────────────

/**
 * Fill a custom dropdown (non-native <select>) by:
 * 1. Clicking the trigger element to open the dropdown.
 * 2. Waiting for the dropdown menu to render.
 * 3. Finding the option that matches the target value.
 * 4. Clicking the matching option.
 * @param {Element} triggerEl  - The clickable dropdown trigger
 * @param {string} targetValue - The display text to match
 * @param {number} timeout     - Max wait ms for dropdown to open
 * @returns {Promise<boolean>} - true if option was selected
 */
export async function fillCustomDropdown(triggerEl, targetValue, timeout = 3000) {
  if (!targetValue) return false;

  // Click to open
  triggerEl.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
  triggerEl.click();

  // Wait for dropdown portal/menu to appear
  const startTime = Date.now();
  let menu = null;

  while (Date.now() - startTime < timeout) {
    // Common dropdown menu selectors
    menu =
      document.querySelector('[role="listbox"]') ||
      document.querySelector('[class*="dropdown-menu"]') ||
      document.querySelector('[class*="dropdownMenu"]') ||
      document.querySelector('[class*="menu-list"]') ||
      document.querySelector('[class*="menuList"]') ||
      document.querySelector('.MuiMenu-list') ||
      document.querySelector('[class*="options-container"]');

    if (menu) break;
    await sleep(80);
  }

  if (!menu) {
    // Try to close if stuck open
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    return false;
  }

  // Find matching option
  const normalizedTarget = targetValue.toLowerCase().trim();
  const options = Array.from(
    menu.querySelectorAll('[role="option"], li, [class*="option"], [class*="item"]')
  );

  let matched = options.find(
    (opt) => opt.textContent.trim().toLowerCase() === normalizedTarget
  );

  // Fuzzy fallback
  if (!matched) {
    matched = options.find((opt) =>
      opt.textContent.trim().toLowerCase().includes(normalizedTarget)
    );
  }

  if (!matched) {
    // Close dropdown
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    return false;
  }

  matched.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
  matched.click();
  matched.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));

  await sleep(100);
  return true;
}

/**
 * Fill a native <select> element with a matching option value.
 * @param {HTMLSelectElement} el
 * @param {string} targetValue
 * @returns {boolean}
 */
export function fillNativeSelect(el, targetValue) {
  const normalizedTarget = targetValue.toLowerCase().trim();
  const option = Array.from(el.options).find(
    (o) => o.text.toLowerCase().trim() === normalizedTarget || o.value.toLowerCase().trim() === normalizedTarget
  );
  if (!option) return false;

  el.value = option.value;
  el.dispatchEvent(new Event('change', { bubbles: true }));
  return true;
}

// ─── Size row filling ──────────────────────────────────────────────────────────

/**
 * Fill size rows in the active product tab.
 * @param {object[]} templateSizes
 * @param {boolean} overwriteExisting
 * @returns {Promise<{filled: number, skipped: number, unmatched: string[]}>}
 */
export async function fillSizeRows(templateSizes, overwriteExisting = false) {
  const domRows = detectSizeRows();
  if (!domRows.length) return { filled: 0, skipped: 0, unmatched: [] };

  const matchResults = matchAllSizeRows(domRows, templateSizes);
  let filled = 0;
  let skipped = 0;
  const unmatched = [];

  const fields = ['inventory', 'chestSize', 'bustSize', 'lengthSize', 'hipSize', 'shoulderSize', 'waistSize', 'weightKg'];

  for (const { domRow, templateEntry, matched } of matchResults) {
    if (!matched) {
      unmatched.push(domRow.sizeLabel);
      continue;
    }

    const filledControlsInRow = new Set();

    for (const f of fields) {
      let targetVal = templateEntry[f];
      if ((targetVal === undefined || targetVal === '' || targetVal === null) && f === 'weightKg') {
        targetVal = templateEntry.kidsWeightKg;
      }
      if ((targetVal === undefined || targetVal === '' || targetVal === null) && f === 'chestSize') {
        targetVal = templateEntry.bustSize;
      }
      if ((targetVal === undefined || targetVal === '' || targetVal === null) && f === 'bustSize') {
        targetVal = templateEntry.chestSize;
      }

      if (targetVal === undefined || targetVal === null || targetVal === '') continue;

      let el = domRow[f + 'El'] || domRow.fields?.[f] || (f === 'weightKg' ? domRow.weightEl : null);
      if (!el && f === 'chestSize') {
        el = domRow.bustSizeEl || domRow.fields?.bustSize;
      }
      if (!el && f === 'bustSize') {
        el = domRow.chestSizeEl || domRow.fields?.chestSize;
      }
      if (!el || filledControlsInRow.has(el)) continue;

      const current = el.value?.trim() || el.textContent?.trim() || '';
      if (!overwriteExisting && current && current !== '0') {
        skipped++;
      } else {
        if (el.tagName === 'SELECT') {
          fillNativeSelect(el, String(targetVal));
        } else if (el.getAttribute('role') === 'combobox' || el.getAttribute('aria-haspopup')) {
          await fillCustomDropdown(el, String(targetVal));
        } else {
          setNativeValue(el, String(targetVal));
        }
        filled++;
      }
    }

    await sleep(50); // Small delay to let React re-render
  }

  return { filled, skipped, unmatched };
}

// ─── Main autofill orchestrator ────────────────────────────────────────────────

/**
 * Fill the current (active) product tab with the given template.
 * @param {object} template
 * @param {object} options
 * @param {boolean} options.overwriteExisting - overwrite non-empty fields
 * @returns {Promise<object>} - fill report
 */
export async function fillProductTab(template, options = {}) {
  const { overwriteExisting = false } = options;
  const { detected, ambiguous } = detectFields();

  const report = {
    filled: [],
    skipped: [],
    missing: [],
    ambiguous: Array.from(ambiguous.keys()),
    failed: [],
    sizeReport: null,
  };

  // Fill global fields
  for (const [fieldKey, fieldDef] of Object.entries(FIELD_REGISTRY)) {
    const templateValue = template.fields[fieldKey];

    if (templateValue === '' || templateValue === undefined || templateValue === null) {
      report.missing.push(fieldKey);
      continue;
    }

    if (!detected.has(fieldKey)) {
      report.missing.push(fieldKey);
      continue;
    }

    const { element } = detected.get(fieldKey);
    const currentValue = element.value?.trim() || element.textContent?.trim() || '';

    // Skip if non-empty and we're not overwriting
    if (!overwriteExisting && currentValue && currentValue !== '0') {
      report.skipped.push(fieldKey);
      continue;
    }

    try {
      let success = false;

      if (element.tagName === 'SELECT') {
        success = fillNativeSelect(element, templateValue);
      } else if (
        fieldDef.type === 'custom-dropdown' ||
        element.getAttribute('role') === 'combobox'
      ) {
        success = await fillCustomDropdown(element, templateValue);
      } else {
        setNativeValue(element, templateValue);
        success = true;
      }

      if (success) {
        report.filled.push(fieldKey);
      } else {
        report.failed.push(fieldKey);
      }
    } catch (err) {
      console.error('[MCA] Failed to fill field:', fieldKey, err);
      report.failed.push(fieldKey);
    }

    await sleep(100); // Throttle to let React reconcile
  }

  // Fill size rows
  if (template.sizes && template.sizes.length > 0) {
    report.sizeReport = await fillSizeRows(template.sizes, overwriteExisting);
  }

  return report;
}

// ─── Multi-tab orchestration ───────────────────────────────────────────────────

/**
 * Fill all product tabs sequentially.
 * @param {object} template
 * @param {Element[]} productTabs
 * @param {object} options
 * @returns {Promise<object[]>} - array of reports per tab
 */
export async function fillAllProductTabs(template, productTabs, options = {}) {
  const reports = [];

  if (!productTabs || productTabs.length === 0) {
    // No tabs found; fill current view directly
    const report = await fillProductTab(template, options);
    reports.push({ tabIndex: 0, tabLabel: 'Default', report });
    return reports;
  }

  for (let i = 0; i < productTabs.length; i++) {
    const tab = productTabs[i];
    const tabLabel = tab.textContent?.trim() || `Product ${i + 1}`;

    // Click the tab to activate it
    tab.click();
    await sleep(600); // Wait for tab content to render

    const report = await fillProductTab(template, options);
    reports.push({ tabIndex: i, tabLabel, report });

    await sleep(200);
  }

  return reports;
}

// ─── Utility ──────────────────────────────────────────────────────────────────
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
