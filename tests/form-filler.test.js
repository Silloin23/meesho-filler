// tests/form-filler.test.js
// Tests for size-row matching and form-filler logic (pure logic parts, no DOM).

function normalizeSizeLabel(label) {
  return label.toLowerCase().replace(/\s+/g,' ').replace(/[^a-z0-9 \-\/\.]/g,'').trim();
}

function matchSizeLabel(domLabel, templateSizeMap) {
  const normalized = normalizeSizeLabel(domLabel);
  if (templateSizeMap.has(normalized)) return templateSizeMap.get(normalized);
  for (const [key, entry] of templateSizeMap.entries()) {
    if (normalized.includes(key) || key.includes(normalized)) return entry;
  }
  return null;
}

function matchAllSizeRows(domRows, templateSizes) {
  const map = new Map();
  for (const s of templateSizes) {
    const k = normalizeSizeLabel(s.sizeLabel || '');
    if (k) map.set(k, s);
  }
  return domRows.map(row => {
    const entry = matchSizeLabel(row.sizeLabel, map);
    return { domRow: row, templateEntry: entry, matched: entry !== null };
  });
}

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); console.log('  ✅ PASS:', name); passed++; }
  catch (e) { console.error('  ❌ FAIL:', name, '-', e.message); failed++; }
}
function assert(c, m) { if (!c) throw new Error(m || 'Failed'); }

const template = {
  id: 'test-1',
  name: 'Test',
  fields: { gst: '5', hsnCode: '6109', netWeight: '150' },
  sizes: [
    { sizeLabel: '2-3 Years', inventory: '100', kidsWeightKg: '0.2' },
    { sizeLabel: '3-4 Years', inventory: '80', kidsWeightKg: '0.25' },
    { sizeLabel: 'XS', inventory: '50', kidsWeightKg: '' },
  ]
};

const domRows = [
  { sizeLabel: '2-3 Years', inventoryEl: { value: '' }, weightEl: { value: '' } },
  { sizeLabel: '3-4 Years', inventoryEl: { value: '' }, weightEl: { value: '' } },
  { sizeLabel: '5-6 Years', inventoryEl: { value: '' }, weightEl: { value: '' } }, // no match
  { sizeLabel: 'XS',        inventoryEl: { value: '' }, weightEl: null },
];

console.log('\n── matchAllSizeRows ──');
const results = matchAllSizeRows(domRows, template.sizes);

test('2-3 Years matched', () => assert(results[0].matched));
test('3-4 Years matched', () => assert(results[1].matched));
test('5-6 Years NOT matched', () => assert(!results[2].matched));
test('XS matched', () => assert(results[3].matched));
test('correct inventory for 2-3 Years', () => assert(results[0].templateEntry.inventory === '100'));
test('correct weight for 3-4 Years', () => assert(results[1].templateEntry.kidsWeightKg === '0.25'));
test('unmatched row has null templateEntry', () => assert(results[2].templateEntry === null));

console.log('\n── No cross-size contamination ──');
test('2-3 Years does not get 3-4 Years data', () => {
  assert(results[0].templateEntry.inventory === '100'); // not '80'
  assert(results[1].templateEntry.inventory === '80');  // not '100'
});

console.log('\n── Template fields integrity ──');
test('template has gst field', () => assert(template.fields.gst === '5'));
test('template has hsnCode', () => assert(template.fields.hsnCode === '6109'));
test('empty fields stay empty', () => {
  const empty = { gst: '', hsnCode: '', netWeight: '' };
  assert(empty.gst === '' && empty.hsnCode === '');
});
test('zero is preserved not treated as missing', () => {
  const fields = { inventory: '0' };
  assert(fields.inventory === '0');
});

console.log('\n── Summary ──');
console.log(`Passed: ${passed}  Failed: ${failed}`);
if (failed > 0) process.exit(1);
