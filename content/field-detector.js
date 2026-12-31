// content/field-detector.js
// Reads the current values of all detected fields for "Save Current Catalog" capture.

import { detectFields, detectSizeRows, getAccessibleLabel } from './field-matcher.js';
import { FIELD_REGISTRY } from '../shared/constants.js';

function isPlaceholder(t) {
  if (!t) return true;
  const c = String(t).trim().toLowerCase();
  return /^(select|choose|search|pick|none|n\/a|--|-)\b/i.test(c);
}

function cleanVal(v) {
  if (!v) return '';
  const str = String(v).replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
  const m = str.match(/^(\d+(?:\.\d+)?)\s*(?:\(inch\)|\(inches\)|\(in\)|inch|inches|in|"|'')?$/i);
  return m ? m[1] : str;
}

function readElementValue(el) {
  if (!el) return '';
  if (el.tagName === 'SELECT') {
    const raw = el.options[el.selectedIndex]?.text || el.value || '';
    return isPlaceholder(raw) ? '' : cleanVal(raw);
  }
  const innerInp = el.querySelector?.('input');
  if (innerInp && innerInp.value && !isPlaceholder(innerInp.value)) {
    return cleanVal(innerInp.value);
  }
  const dataVal = el.getAttribute?.('data-value') || el.getAttribute?.('value');
  if (dataVal && !isPlaceholder(dataVal)) return cleanVal(dataVal);
  const span = el.querySelector?.('[class*="value" i], [class*="selected" i]');
  if (span && span.textContent && !isPlaceholder(span.textContent)) return cleanVal(span.textContent);
  const raw = el.value !== undefined ? String(el.value).trim() : (el.textContent?.trim() || '');
  return isPlaceholder(raw) ? '' : cleanVal(raw);
}

/**
 * Capture the current visible values of all supported fields.
 * Returns an object ready to be used as template fields + sizes.
 * @returns {{ fields: object, sizes: object[], detectionSummary: object }}
 */
export function captureCurrentForm() {
  const { detected, ambiguous } = detectFields();
  const fields = {};
  const detectionSummary = {
    captured: [],
    missing: [],
    ambiguous: Array.from(ambiguous.keys()),
    empty: [],
  };

  for (const fieldKey of Object.keys(FIELD_REGISTRY)) {
    if (detected.has(fieldKey)) {
      const { element } = detected.get(fieldKey);
      let value = '';

      if (element.tagName === 'SELECT') {
        value = element.options[element.selectedIndex]?.text || '';
      } else if (element.getAttribute('role') === 'combobox' || element.getAttribute('role') === 'listbox' || element.getAttribute('aria-haspopup')) {
        value = readElementValue(element);
      } else {
        value = element.value?.trim() || '';
      }

      fields[fieldKey] = value;

      if (value === '') {
        detectionSummary.empty.push(fieldKey);
      } else {
        detectionSummary.captured.push(fieldKey);
      }
    } else {
      fields[fieldKey] = '';
      detectionSummary.missing.push(fieldKey);
    }
  }

  // Capture size rows
  const domRows = detectSizeRows();
  const sizes = domRows.map((row) => {
    const chest = readElementValue(row.chestSizeEl || row.fields?.chestSize);
    const bust = readElementValue(row.bustSizeEl || row.fields?.bustSize);
    const len = readElementValue(row.lengthSizeEl || row.fields?.lengthSize);
    const hip = readElementValue(row.hipSizeEl || row.fields?.hipSize);
    const shldr = readElementValue(row.shoulderSizeEl || row.fields?.shoulderSize);
    const waist = readElementValue(row.waistSizeEl || row.fields?.waistSize);
    const wt = readElementValue(row.weightEl || row.weightKgEl || row.fields?.weightKg);
    const inv = readElementValue(row.inventoryEl || row.fields?.inventory);
    return {
      size: row.sizeLabel,
      sizeLabel: row.sizeLabel,
      inventory: inv,
      chestSize: chest || bust,
      bustSize: bust || chest,
      lengthSize: len,
      hipSize: hip,
      shoulderSize: shldr,
      waistSize: waist,
      weightKg: wt,
      kidsWeightKg: wt,
    };
  });

  return { fields, sizes, detectionSummary };
}
