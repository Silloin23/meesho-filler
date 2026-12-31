// tests/size-matcher.test.js
// Unit tests for size label normalization and matching.

function sanitizeSizeText(rawText) {
  if (!rawText) return '';
  return rawText
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\u00A0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isInvalidSizeLabel(rawText) {
  if (!rawText) return true;
  const clean = sanitizeSizeText(rawText);
  if (!clean) return true;
  const t = clean.toLowerCase();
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

function normalizeSizeLabel(label) {
  if (!label) return '';
  const clean = sanitizeSizeText(label);
  if (!clean) return '';
  let str = clean
    .toLowerCase()
    .replace(/\*+/g, '')
    .replace(/^(size|age)\s*[:\-–—]\s*/i, '')
    .replace(/\(.*?\)/g, '')
    .replace(/(\d+)\s*(?:-|to|–|—)\s*(\d+)/g, '$1-$2')
    .replace(/(\d+(?:-\d+)?)\s*(?:yrs|yr|y|years)\b/gi, '$1 years')
    .replace(/(\d+(?:-\d+)?)\s*(?:months|month|mo|mon)\b/gi, '$1 months')
    .replace(/\b(free\s*size|freesize|free|fs|one\s*size|os)\b/gi, 'free size')
    .replace(/\bextra\s*small\b/gi, 'xs')
    .replace(/\bx-small\b/gi, 'xs')
    .replace(/\bsmall\b/gi, 's')
    .replace(/\bmedium\b/gi, 'm')
    .replace(/\blarge\b/gi, 'l')
    .replace(/\bextra\s*large\b/gi, 'xl')
    .replace(/\bx-large\b/gi, 'xl')
    .replace(/\bdouble\s*extra\s*large\b/gi, 'xxl')
    .replace(/\b2xl\b/gi, 'xxl')
    .replace(/\b3xl\b/gi, 'xxxl')
    .replace(/[^a-z0-9\s\-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  str = str.replace(/(\d+-\d+)y\b/g, '$1 years');
  return str;
}

function buildTemplateSizeMap(templateSizes) {
  const map = new Map();
  if (!Array.isArray(templateSizes)) return map;
  for (const entry of templateSizes) {
    const key = normalizeSizeLabel(entry.sizeLabel || '');
    if (key) map.set(key, entry);
  }
  return map;
}

function matchSizeLabel(domLabel, templateSizeMap) {
  if (isInvalidSizeLabel(domLabel)) return null;
  const normalized = normalizeSizeLabel(domLabel);
  if (!normalized) return null;

  if (templateSizeMap.has(normalized)) return templateSizeMap.get(normalized);

  for (const [key, entry] of templateSizeMap.entries()) {
    if (key === normalized) return entry;
  }

  if (normalized.length > 2) {
    for (const [key, entry] of templateSizeMap.entries()) {
      if (key.length > 2) {
        const regex = new RegExp(`(^|\\s)${key}(\\s|$)`);
        if (regex.test(normalized)) return entry;
      }
    }
  }

  return null;
}

function matchAllSizeRows(domRows, templateSizes) {
  const map = buildTemplateSizeMap(templateSizes);
  const availableTemplateSizes = (templateSizes || []).map(s => s.sizeLabel).filter(Boolean);

  return (domRows || []).map((row) => {
    if (isInvalidSizeLabel(row.sizeLabel)) {
      return {
        domRow: row,
        templateEntry: null,
        matched: false,
        reason: `Ignored row: "${row.sizeLabel}" appears to be a header, selector, or action row`,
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

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); console.log('  ✅ PASS:', name); passed++; }
  catch (e) { console.error('  ❌ FAIL:', name, '-', e.message); failed++; }
}
function assert(cond, msg) { if (!cond) throw new Error(msg || 'Failed'); }
function assertEqual(a, b, msg) { if (a !== b) throw new Error((msg||'') + ` Expected "${b}", got "${a}"`); }

const templateSizes = [
  { sizeLabel: '2-3 Years', inventory: '100', kidsWeightKg: '0.2' },
  { sizeLabel: '3-4 Years', inventory: '80',  kidsWeightKg: '0.25' },
  { sizeLabel: '4-5 Years', inventory: '60',  kidsWeightKg: '0.3' },
  { sizeLabel: 'XS', inventory: '50', kidsWeightKg: '' },
  { sizeLabel: 'M',  inventory: '120', kidsWeightKg: '' },
  { sizeLabel: 'Free Size', inventory: '200', kidsWeightKg: '0.15' },
];

const map = buildTemplateSizeMap(templateSizes);

console.log('\n── Invalid Header & Selector Row Rejection ──');
test('Rejects "Sizes" header', () => assert(isInvalidSizeLabel('Sizes')));
test('Rejects "Select Size" dropdown prompt', () => assert(isInvalidSizeLabel('Select Size')));
test('Rejects "Size (Age Group)" column header', () => assert(isInvalidSizeLabel('Size (Age Group)')));
test('Rejects "Apply to all" bulk action', () => assert(isInvalidSizeLabel('Apply to all')));
test('Rejects "Available Sizes" header', () => assert(isInvalidSizeLabel('Available Sizes')));
test('Rejects invisible zero-width space "\\u200B"', () => assert(isInvalidSizeLabel('\u200B')));
test('Rejects invisible zero-width no-break space "\\uFEFF"', () => assert(isInvalidSizeLabel('\uFEFF')));
test('Rejects spacer with zero-width space and padding " \\u200B "', () => assert(isInvalidSizeLabel(' \u200B ')));
test('Accepts valid size "2-3 Years"', () => assert(!isInvalidSizeLabel('2-3 Years')));
test('Accepts valid size "M"', () => assert(!isInvalidSizeLabel('M')));
test('Accepts valid size "Free Size"', () => assert(!isInvalidSizeLabel('Free Size')));
test('Accepts valid size containing zero-width padding "\\u200B2-3 Years\\u200B"', () => assert(!isInvalidSizeLabel('\u200B2-3 Years\u200B')));

console.log('\n── Size label normalization ──');
test('exact match 2-3 Years', () => assert(matchSizeLabel('2-3 Years', map) !== null));
test('zero-width padded DOM label "\\u200B2-3 Years\\u200B" matches "2-3 Years"', () => {
  const match = matchSizeLabel('\u200B2-3 Years\u200B', map);
  assert(match !== null);
  assertEqual(match.sizeLabel, '2-3 Years');
});
test('non-breaking space DOM label "2\\u00A0-\\u00A03\\u00A0Years" matches "2-3 Years"', () => {
  const match = matchSizeLabel('2\u00A0-\u00A03\u00A0Years', map);
  assert(match !== null);
  assertEqual(match.sizeLabel, '2-3 Years');
});
test('case insensitive 3-4 years', () => assert(matchSizeLabel('3-4 years', map) !== null));
test('extra whitespace', () => assert(matchSizeLabel('  4-5 Years  ', map) !== null));
test('2-3 Yrs abbreviation matches 2-3 Years', () => assert(matchSizeLabel('2-3 Yrs', map) !== null));
test('2-3y abbreviation matches 2-3 Years', () => assert(matchSizeLabel('2-3y', map) !== null));
test('2 - 3 Years with spaced dash matches 2-3 Years', () => assert(matchSizeLabel('2 - 3 Years', map) !== null));
test('FS abbreviation matches Free Size', () => assert(matchSizeLabel('FS', map) !== null));
test('XS exact', () => assert(matchSizeLabel('XS', map) !== null));
test('M exact', () => assert(matchSizeLabel('M', map) !== null));
test('Strict letter size: "3-4 years (92-98 cm)" must NOT match "M" via cm substring', () => {
  const match = matchSizeLabel('3-4 years (92-98 cm)', map);
  assert(match !== null);
  assertEqual(match.sizeLabel, '3-4 Years'); // MUST NOT match 'M'!
});
test('unmatched size returns null', () => assert(matchSizeLabel('5-6 Years', map) === null));
test('unmatched XL returns null', () => assert(matchSizeLabel('XL', map) === null));

test('correct inventory for 2-3 Years', () => {
  const entry = matchSizeLabel('2-3 Years', map);
  assertEqual(entry?.inventory, '100');
});
test('correct weight for 3-4 Years', () => {
  const entry = matchSizeLabel('3-4 Years', map);
  assertEqual(entry?.kidsWeightKg, '0.25');
});

console.log('\n── matchAllSizeRows ──');
const domRows = [
  { sizeLabel: '2-3 Years', inventoryEl: {}, weightEl: {} },
  { sizeLabel: 'Select Size', inventoryEl: {}, weightEl: {} }, // header / selector row
  { sizeLabel: '5-6 Years', inventoryEl: {}, weightEl: {} }, // unmatched
  { sizeLabel: 'XS', inventoryEl: {}, weightEl: {} },
];

const results = matchAllSizeRows(domRows, templateSizes);
test('first row matched 2-3 Years', () => assert(results[0].matched === true));
test('selector row ignored with explanation', () => {
  assert(results[1].matched === false);
  assert(results[1].reason.includes('appears to be a header'));
});
test('unmatched row has clear explanation', () => {
  assert(results[2].matched === false);
  assert(results[2].reason.includes('does not match any template size'));
  assert(results[2].reason.includes('5-6 Years'));
});
test('XS matched', () => assert(results[3].matched === true));

console.log('\n── Summary ──');
console.log(`Passed: ${passed}  Failed: ${failed}`);
if (failed > 0) process.exit(1);

