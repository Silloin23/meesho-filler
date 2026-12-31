// content/field-matcher.js
// Robust field detection and label matching for Meesho catalog forms.
// Strategy (prioritized):
// 1. Known stable selectors verified against actual page.
// 2. Associated <label> elements.
// 3. aria-label, aria-labelledby, placeholder.
// 4. Nearby visible text nodes.
// 5. Normalized alias matching.

import { FIELD_REGISTRY, SIZE_FIELD_REGISTRY } from '../shared/constants.js';

// ─── Label normalization ──────────────────────────────────────────────────────

/**
 * Normalize a label string for matching.
 * Strips parenthetical units, punctuation, and normalizes whitespace.
 * @param {string} str
 * @returns {string}
 */
export function normalizeLabel(str) {
  if (!str) return '';
  return str
    .toLowerCase()
    .replace(/\(.*?\)/g, '') // remove parenthetical content like (KILOGRAM), (N), (In Kgs)
    .replace(/[^a-z0-9\s]/g, ' ') // replace punctuation with space
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Build a reverse lookup map: normalized alias -> field key
 * @param {object} registry
 * @returns {Map<string, string>}
 */
function buildAliasMap(registry) {
  const map = new Map();
  for (const [key, def] of Object.entries(registry)) {
    for (const alias of def.aliases) {
      map.set(normalizeLabel(alias), key);
    }
  }
  return map;
}

const FIELD_ALIAS_MAP = buildAliasMap(FIELD_REGISTRY);
const SIZE_ALIAS_MAP = buildAliasMap(SIZE_FIELD_REGISTRY);

/**
 * Look up a normalized label against the alias maps.
 * @param {string} normalizedLabel
 * @returns {{ fieldKey: string, registry: 'field'|'size' }|null}
 */
export function lookupFieldKey(normalizedLabel) {
  if (FIELD_ALIAS_MAP.has(normalizedLabel)) {
    return { fieldKey: FIELD_ALIAS_MAP.get(normalizedLabel), registry: 'field' };
  }
  if (SIZE_ALIAS_MAP.has(normalizedLabel)) {
    return { fieldKey: SIZE_ALIAS_MAP.get(normalizedLabel), registry: 'size' };
  }
  return null;
}

// ─── Label extraction helpers ─────────────────────────────────────────────────

/**
 * Get the accessible label for a given input/select/textarea element.
 * Tries aria-labelledby, aria-label, associated <label>, then nearby text.
 * @param {Element} el
 * @returns {string}
 */
export function getAccessibleLabel(el) {
  // 1. aria-labelledby
  const lblBy = el.getAttribute('aria-labelledby');
  if (lblBy) {
    const target = document.getElementById(lblBy);
    if (target) return target.textContent.trim();
  }

  // 2. aria-label
  const ariaLabel = el.getAttribute('aria-label');
  if (ariaLabel) return ariaLabel.trim();

  // 3. id-linked <label>
  const id = el.id;
  if (id) {
    const linked = document.querySelector(`label[for="${CSS.escape(id)}"]`);
    if (linked) return linked.textContent.trim();
  }

  // 4. Wrapping <label>
  const wrappingLabel = el.closest('label');
  if (wrappingLabel) return wrappingLabel.textContent.trim();

  // 5. Nearby preceding text – walk up to a small container and look for label-like text
  const nearbyLabel = findNearbyLabelText(el);
  if (nearbyLabel) return nearbyLabel;

  // 6. placeholder
  const ph = el.getAttribute('placeholder');
  if (ph) return ph.trim();

  return '';
}

/**
 * Walk up the DOM to find a sibling or ancestor text that looks like a label.
 * @param {Element} el
 * @returns {string}
 */
function findNearbyLabelText(el) {
  let node = el;
  for (let i = 0; i < 5; i++) {
    node = node.parentElement;
    if (!node) break;

    // Check siblings before this element
    for (const child of node.children) {
      if (child === el || child.contains(el)) break;
      const text = child.textContent.trim();
      if (text && text.length < 120) return text;
    }

    // Check if parent itself has meaningful text (excluding input text)
    const directText = Array.from(node.childNodes)
      .filter((n) => n.nodeType === Node.TEXT_NODE)
      .map((n) => n.textContent.trim())
      .filter(Boolean)
      .join(' ');
    if (directText && directText.length < 120) return directText;
  }
  return '';
}

// ─── Field discovery ──────────────────────────────────────────────────────────

/**
 * Find all interactive elements in the document that could be catalog fields.
 * @returns {Element[]}
 */
function getAllFormElements() {
  return Array.from(
    document.querySelectorAll(
      'input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="checkbox"]):not([type="radio"]):not([type="password"]), ' +
        'textarea, ' +
        'select, ' +
        '[role="combobox"], ' +
        '[role="listbox"], ' +
        '[contenteditable="true"]'
    )
  ).filter((el) => {
    // Skip invisible elements
    const rect = el.getBoundingClientRect();
    return rect.width > 0 || rect.height > 0;
  });
}

/**
 * Detect a Meesho product tab container.
 * Returns an array of tab button elements or empty if not found.
 * @returns {Element[]}
 */
export function detectProductTabs() {
  // Common Meesho tab patterns
  const tabSelectors = [
    '[role="tab"]',
    '.product-tab',
    '[data-testid*="product-tab"]',
    'button[class*="Tab"]',
    'div[class*="tab"][role="button"]',
  ];

  for (const sel of tabSelectors) {
    const tabs = Array.from(document.querySelectorAll(sel));
    if (tabs.length > 0) return tabs;
  }

  // Fallback: look for elements with text like "Product 1", "Product 2"
  const allButtons = Array.from(document.querySelectorAll('button, [role="tab"]'));
  const productTabs = allButtons.filter((btn) =>
    /product\s*\d+/i.test(btn.textContent.trim())
  );
  return productTabs;
}

/**
 * Detect size table rows in the current view.
 * Returns array of objects: { sizeLabel, row: Element, inventoryEl, weightEl }
 * @returns {object[]}
 */
export function detectSizeRows() {
  const rows = [];

  // Look for table rows or grid rows that contain a size label
  const tableRows = Array.from(
    document.querySelectorAll('tr, [role="row"], [class*="size-row"], [class*="sizeRow"]')
  );

  for (const row of tableRows) {
    const cells = Array.from(row.querySelectorAll('td, [role="cell"], [class*="cell"], th'));
    if (cells.length < 2) continue;

    // The first non-empty cell text that looks like a size label
    const firstCellText = cells[0]?.textContent?.trim() || '';
    if (!firstCellText) continue;

    // Check if this looks like a size label (not a header)
    if (/^(size|inventory|qty|weight|s\.no|#)/i.test(firstCellText)) continue;

    // Find all controls within this row (inputs, selects, custom comboboxes, dropdowns)
    const controls = Array.from(row.querySelectorAll(
      'input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]):not([type="submit"]):not([type="button"]), select, [role="combobox"], [aria-haspopup], [class*="custom-dropdown-trigger"], [class*="MuiSelect-select"], [class*="select" i], button[aria-haspopup], button[class*="select" i]'
    ));
    const checkboxEl = row.querySelector('input[type="checkbox"], [role="checkbox"]');

    const fields = {
      inventory: null,
      chestSize: null,
      bustSize: null,
      lengthSize: null,
      hipSize: null,
      shoulderSize: null,
      waistSize: null,
      weightKg: null,
    };

    // Header matching if inside a table with header
    const table = row.closest ? (row.closest('table') || row.closest('[role="table"], [role="grid"]')) : null;
    if (table) {
      const headerRow = table.querySelector('thead tr') || table.querySelector('tr:first-child') || table.querySelector('[role="row"]:first-child');
      if (headerRow && headerRow !== row) {
        const headerCells = Array.from(headerRow.querySelectorAll('th, td, [role="columnheader"], [role="cell"]'));
        headerCells.forEach((th, idx) => {
          const hNorm = normalizeLabel(th.textContent);
          if (cells[idx]) {
            const ctrl = cells[idx].querySelector('input, select, [role="combobox"], [aria-haspopup], [class*="select" i]') || (cells[idx].matches?.('input, select, [role="combobox"], [aria-haspopup]') ? cells[idx] : null);
            if (ctrl) {
              if (hNorm.includes('inventory') || hNorm.includes('qty')) fields.inventory = ctrl;
              else if (hNorm.includes('chest')) fields.chestSize = ctrl;
              else if (hNorm.includes('bust')) fields.bustSize = ctrl;
              else if (hNorm.includes('length')) fields.lengthSize = ctrl;
              else if (hNorm.includes('hip')) fields.hipSize = ctrl;
              else if (hNorm.includes('shoulder')) fields.shoulderSize = ctrl;
              else if (hNorm.includes('waist')) fields.waistSize = ctrl;
              else if (hNorm.includes('weight') || hNorm.includes('kg')) fields.weightKg = ctrl;
            }
          }
        });
      }
    }

    for (const inp of controls) {
      const lbl = normalizeLabel(getAccessibleLabel(inp));
      if (!fields.inventory && (lbl.includes('inventory') || lbl.includes('qty') || lbl.includes('quantity'))) {
        fields.inventory = inp;
      } else if (!fields.chestSize && lbl.includes('chest')) {
        fields.chestSize = inp;
      } else if (!fields.bustSize && lbl.includes('bust')) {
        fields.bustSize = inp;
      } else if (!fields.lengthSize && lbl.includes('length')) {
        fields.lengthSize = inp;
      } else if (!fields.hipSize && lbl.includes('hip')) {
        fields.hipSize = inp;
      } else if (!fields.shoulderSize && lbl.includes('shoulder')) {
        fields.shoulderSize = inp;
      } else if (!fields.waistSize && lbl.includes('waist')) {
        fields.waistSize = inp;
      } else if (!fields.weightKg && (lbl.includes('weight') || lbl.includes('kg'))) {
        fields.weightKg = inp;
      }
    }

    // Positional fallback for inventory and weight
    if (!fields.inventory && controls.length >= 1) fields.inventory = controls[0];
    if (!fields.weightKg && controls.length >= 2) fields.weightKg = controls[1];

    if (fields.inventory || fields.weightKg || fields.bustSize || fields.chestSize || checkboxEl) {
      rows.push({
        sizeLabel: firstCellText,
        row,
        checkboxEl,
        inventoryEl: fields.inventory,
        chestSizeEl: fields.chestSize || fields.bustSize,
        bustSizeEl: fields.bustSize || fields.chestSize,
        lengthSizeEl: fields.lengthSize,
        hipSizeEl: fields.hipSize,
        shoulderSizeEl: fields.shoulderSize,
        waistSizeEl: fields.waistSize,
        weightEl: fields.weightKg,
        weightKgEl: fields.weightKg,
        fields,
      });
    }
  }

  return rows;
}

/**
 * Main field detection: scan the page and return a map of fieldKey -> { element, label, confidence }.
 * @returns {Map<string, {element: Element, label: string, confidence: 'high'|'low'}>}
 */
export function detectFields() {
  const detected = new Map();
  const ambiguous = new Map(); // fieldKey -> count (for ambiguity detection)

  const elements = getAllFormElements();

  for (const el of elements) {
    const rawLabel = getAccessibleLabel(el);
    if (!rawLabel) continue;

    const normalized = normalizeLabel(rawLabel);
    const match = lookupFieldKey(normalized);
    if (!match) continue;

    const { fieldKey } = match;

    if (detected.has(fieldKey)) {
      // Mark as ambiguous
      ambiguous.set(fieldKey, (ambiguous.get(fieldKey) || 1) + 1);
    } else {
      detected.set(fieldKey, {
        element: el,
        label: rawLabel,
        confidence: 'high',
      });
    }
  }

  // Remove ambiguous fields from detected map (they'll be reported separately)
  for (const key of ambiguous.keys()) {
    if ((ambiguous.get(key) || 0) > 1) {
      detected.delete(key);
    }
  }

  return { detected, ambiguous };
}

/**
 * Check whether a Meesho catalog form is present on the current page.
 * @returns {boolean}
 */
export function isCatalogFormPresent() {
  // Look for known Meesho form landmarks
  const indicators = [
    '[class*="catalog"]',
    '[class*="Catalog"]',
    '[data-testid*="catalog"]',
    'form',
    '[class*="product-form"]',
    '[class*="productForm"]',
  ];

  for (const sel of indicators) {
    if (document.querySelector(sel)) return true;
  }

  // Fallback: at least 3 supported labels visible on page
  const elements = getAllFormElements();
  let matchCount = 0;
  for (const el of elements) {
    const lbl = normalizeLabel(getAccessibleLabel(el));
    if (lookupFieldKey(lbl)) matchCount++;
    if (matchCount >= 3) return true;
  }
  return false;
}
