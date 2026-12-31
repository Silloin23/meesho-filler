// shared/size-matcher.js
// Matches template size entries to live DOM size rows by label text.

/**
 * Clean size text and strip zero-width characters and invisible Unicode markers.
 * @param {string} rawText
 * @returns {string}
 */
export function sanitizeSizeText(rawText) {
  if (!rawText) return '';
  return rawText
    // Remove zero-width spaces and formatting markers
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    // Normalize non-breaking spaces to standard space
    .replace(/\u00A0/g, ' ')
    // Remove duplicate whitespace
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/**
 * Check if a text string is an invalid / non-size label (e.g. table header, action bar).
 * @param {string} rawText
 * @returns {boolean}
 */
export function isInvalidSizeLabel(rawText) {
  if (!rawText) return true;
  const t = sanitizeSizeText(rawText);
  if (!t) return true;
  if (t.length > 35) return true;
  if (/^(size|sizes|available sizes|select size|select a size|choose size|add size|size chart|size guide|all sizes|select all|apply to all|inventory|qty|quantity|weight|net weight|kids weight|s\.?no|#|sl|action|actions|status|price|mrp|sku|product id|barcode|hsn|gst)$/i.test(t)) {
    return true;
  }
  if (/^(size|sizes)\s*[\(\/\-–—:]/i.test(t)) {
    return true;
  }
  if (/\b(age\s*group|select\s*all|apply\s*to\s*all|size\s*chart|size\s*guide|size\s*details|choose\s*size|select\s*size)\b/i.test(t)) {
    return true;
  }
  return false;
}

/**
 * Normalize a size label for robust, canonical matching.
 * Handles age ranges, letter sizes, free size, units, and punctuation safely.
 * @param {string} label
 * @returns {string}
 */
export function normalizeSizeLabel(label) {
  if (!label) return '';
  let str = sanitizeSizeText(label)
    .replace(/\*+/g, '')
    // Strip prefixes like "size:", "age:", "size - "
    .replace(/^(size|age)\s*[:\-–—]\s*/i, '')
    // Strip parenthetical cm/inch/details, e.g. (92-98 cm), (Extra Small)
    .replace(/\(.*?\)/g, '')
    // Normalize dashes and "to": "2 - 3" or "2 to 3" -> "2-3"
    .replace(/(\d+)\s*(?:-|to|–|—)\s*(\d+)/g, '$1-$2')
    // Normalize "years", "yrs", "yr", "y": "2-3 yrs", "2-3y", "2-3 yr" -> "2-3 years"
    .replace(/(\d+(?:-\d+)?)\s*(?:yrs|yr|y|years)\b/gi, '$1 years')
    // Normalize "months", "m", "mo", "mon": "3-6 m", "3-6 mo" -> "3-6 months"
    .replace(/(\d+(?:-\d+)?)\s*(?:months|month|mo|mon)\b/gi, '$1 months')
    // Free size variants
    .replace(/\b(free\s*size|freesize|free|fs|one\s*size|os)\b/gi, 'free size')
    // Word to letter mappings
    .replace(/\bextra\s*small\b/gi, 'xs')
    .replace(/\bx-small\b/gi, 'xs')
    .replace(/\b2xs\b/gi, 'xxs')
    .replace(/\b3xs\b/gi, 'xxxs')
    .replace(/\bsmall\b/gi, 's')
    .replace(/\bmedium\b/gi, 'm')
    .replace(/\blarge\b/gi, 'l')
    .replace(/\bextra\s*large\b/gi, 'xl')
    .replace(/\bx-large\b/gi, 'xl')
    .replace(/\bdouble\s*extra\s*large\b/gi, 'xxl')
    .replace(/\b2xl\b/gi, 'xxl')
    .replace(/\b3xl\b/gi, 'xxxl')
    .replace(/\bxxxxl\b/gi, '4xl')
    .replace(/\b4xl\b/gi, '4xl')
    .replace(/\bxxxxxl\b/gi, '5xl')
    .replace(/\b5xl\b/gi, '5xl')
    .replace(/\b6xl\b/gi, '6xl')
    .replace(/\b7xl\b/gi, '7xl')
    .replace(/\b8xl\b/gi, '8xl')
    .replace(/\b9xl\b/gi, '9xl')
    .replace(/\b10xl\b/gi, '10xl')
    .replace(/[^a-z0-9\s\-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  str = str.replace(/(\d+-\d+)y\b/g, '$1 years');
  return str;
}

/**
 * Build a map from normalized size label -> template size entry.
 * @param {object[]} templateSizes - array of { sizeLabel, inventory, kidsWeightKg }
 * @returns {Map<string, object>}
 */
export function buildTemplateSizeMap(templateSizes) {
  const map = new Map();
  if (!Array.isArray(templateSizes)) return map;
  for (const entry of templateSizes) {
    const key = normalizeSizeLabel(entry.size || entry.sizeLabel || '');
    if (key) map.set(key, entry);
  }
  return map;
}

/**
 * Match a DOM size label string against the template size map.
 * Returns the matching template size entry or null.
 * Strictly prevents substring false positives on single-letter sizes.
 * @param {string} domLabel
 * @param {Map<string, object>} templateSizeMap
 * @returns {object|null}
 */
export function matchSizeLabel(domLabel, templateSizeMap) {
  if (isInvalidSizeLabel(domLabel)) return null;
  const normalized = normalizeSizeLabel(domLabel);
  if (!normalized) return null;

  // 1. Direct match on normalized key
  if (templateSizeMap.has(normalized)) {
    return templateSizeMap.get(normalized);
  }

  // 2. Exact match against map keys
  for (const [key, entry] of templateSizeMap.entries()) {
    if (key === normalized) return entry;
  }

  // 3. Safe token / phrase boundary match for multi-character sizes only (> 2 chars)
  // Single letter sizes ('s', 'm', 'l', 'xs', 'xl', 'xxl') MUST match exactly to prevent false positives.
  if (normalized.length > 2) {
    for (const [key, entry] of templateSizeMap.entries()) {
      if (key.length > 2) {
        // e.g. "2-3 years" matching "kids 2-3 years"
        const regex = new RegExp(`(^|\\s)${key}(\\s|$)`);
        if (regex.test(normalized)) return entry;
      }
    }
  }

  return null;
}

/**
 * Given a list of DOM size rows and template sizes,
 * return detailed match results explaining unmatched rows.
 * @param {Array<{sizeLabel: string, inventoryEl: Element|null, weightEl: Element|null}>} domRows
 * @param {object[]} templateSizes
 * @returns {Array<{domRow: object, templateEntry: object|null, matched: boolean, reason: string}>}
 */
export function matchAllSizeRows(domRows, templateSizes) {
  const map = buildTemplateSizeMap(templateSizes);
  const availableTemplateSizes = (templateSizes || []).map(s => s.size || s.sizeLabel).filter(Boolean);

  return (domRows || []).map((row) => {
    const isInvalid = isInvalidSizeLabel(row.sizeLabel);
    if (isInvalid) {
      return {
        domRow: row,
        templateEntry: null,
        matched: false,
        reason: `Ignored row: "${row.sizeLabel}" appears to be a header, selector, or action row rather than a garment size`,
      };
    }

    const entry = matchSizeLabel(row.sizeLabel, map);
    if (entry) {
      return {
        domRow: row,
        templateEntry: entry,
        matched: true,
        reason: `Matched "${row.sizeLabel}" with template size "${entry.sizeLabel}"`,
      };
    }

    return {
      domRow: row,
      templateEntry: null,
      matched: false,
      reason: `Unmatched: Page size "${row.sizeLabel}" (normalized: "${normalizeSizeLabel(row.sizeLabel)}") does not match any template size (available in template: ${availableTemplateSizes.join(', ') || 'none'})`,
    };
  });
}

/**
 * Canonical Meesho garment sizes set including adult letter/combos and kids month/year sizes.
 */
export const KNOWN_MEESHO_SIZES = new Set([
  // Standard Adult Letter & Number Sizes
  'xxs', 'xs', 's', 'm', 'l', 'xl', 'xxl', 'xxxl', '3xl',
  '4xl', '5xl', '6xl', '7xl', '8xl', '9xl', '10xl',
  'free size', 'lx', 'sm',
  // Combo sizes (both comma and space variants)
  'top xxl, bottom xxxl', 'top xl, bottom xxl', 'top l, bottom xl', 'top m, bottom l',
  'top xxl bottom xxxl', 'top xl bottom xxl', 'top l bottom xl', 'top m bottom l',
  // Numeric waist/chest sizes
  '28', '30', '32', '34', '36', '38', '40', '42', '44', '46', '48',
  // Infant / Baby Month Sizes
  '0-2 months', '2-4 months', '4-6 months', '3 months',
  '0-3 months', '0-6 months', '3-6 months', '6-9 months',
  '6-12 months', '9-12 months', '12-18 months', '18-24 months',
  // Kids Year Sizes
  '0-1 years', '1-2 years', '2-3 years', '3-4 years',
  '4-5 years', '5-6 years', '6-7 years', '7-8 years',
  '8-9 years', '9-10 years', '10-11 years', '11-12 years',
  '12-13 years', '13-14 years', '14-15 years', '15-16 years',
]);

