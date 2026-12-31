// tests/field-matcher.test.js
// Unit tests for label normalization and alias matching logic.
// Run with: node --experimental-vm-modules tests/field-matcher.test.js
// (Or adapt for your test runner like Vitest / Jest)

// ── Inline the pure functions to test without DOM dependency ──────────────────

function normalizeLabel(str) {
  if (!str) return '';
  return str
    .toLowerCase()
    .replace(/\(.*?\)/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const FIELD_ALIASES = {
  gst: ['gst', 'gst%', 'gst percentage', 'gst rate'],
  netWeight: ['net weight', 'net weight (in grams)', 'weight (grams)', 'net wt'],
  hsnCode: ['hsn code', 'hsn', 'hsn no', 'hsn number'],
  netQuantity: ['net quantity', 'net quantity (n)', 'net qty', 'quantity (n)'],
  genericName: ['generic name', 'generic product name'],
  countryOfOrigin: ['country of origin', 'country', 'origin country', 'made in'],
  fabric: ['fabric', 'fabric type', 'material', 'fabric material', 'cloth material', 'garment fabric'],
  manufacturerAddress: ['manufacturer address', 'manufacturer/importer address', 'importer address'],
  manufacturerPincode: ['manufacturer pincode', 'manufacturer pin code', 'pincode', 'pin code'],
  fitShape: ['fit shape', 'fit', 'shape', 'fit type', 'garment fit', 'fit or shape'],
  type: ['type', 'garment type', 'product type', 'top type', 'dress type'],
  length: ['length', 'garment length', 'dress length'],
  neckCollar: ['neck collar', 'neck/collar', 'neck collar type', 'neck or collar', 'neck neckline', 'neck type', 'collar type', 'neckline type', 'neck', 'collar', 'neckline'],
  patternAndPrint: ['pattern and print', 'pattern print', 'print or pattern type', 'print and pattern', 'print pattern', 'pattern or print', 'print'],
  patternType: ['pattern type', 'garment pattern type', 'print type', 'pattern', 'design'],
  sleeveLength: ['sleeve length', 'sleeve type', 'sleeves', 'sleeve'],
  sleeveStyling: ['sleeve styling', 'sleeve style', 'styling sleeve', 'sleeve design'],
  surfaceStyling: ['surface styling', 'surface styling ornamentation', 'surface styling or ornamentation', 'ornamentation', 'surface ornamentation', 'surface design'],
  inventory: ['inventory', 'qty', 'quantity', 'stock'],
  kidsWeightKg: ['kids weight (in kgs) (kilogram)', 'kids weight (in kgs)', 'kids weight', 'weight (kg)', 'weight in kgs'],
};

const aliasToKey = new Map();
for (const [key, aliases] of Object.entries(FIELD_ALIASES)) {
  for (const alias of aliases) {
    aliasToKey.set(normalizeLabel(alias), key);
  }
}

function lookupKey(normalized) {
  return aliasToKey.get(normalized) || null;
}

// ── Test runner ───────────────────────────────────────────────────────────────

let passed = 0; let failed = 0;

function test(name, fn) {
  try {
    fn();
    console.log('  ✅ PASS:', name);
    passed++;
  } catch (e) {
    console.error('  ❌ FAIL:', name);
    console.error('     ', e.message);
    failed++;
  }
}

function assert(condition, msg) {
  if (!condition) throw new Error(msg || 'Assertion failed');
}

function assertEqual(a, b, msg) {
  if (a !== b) throw new Error((msg || '') + ` Expected "${b}", got "${a}"`);
}

// ─── Tests ────────────────────────────────────────────────────────────────────

console.log('\n── normalizeLabel ──');
test('lowercase', () => assertEqual(normalizeLabel('GST'), 'gst'));
test('trim whitespace', () => assertEqual(normalizeLabel('  HSN Code  '), 'hsn code'));
test('strip parenthetical', () => assertEqual(normalizeLabel('Net Quantity (N)'), 'net quantity'));
test('strip complex parenthetical', () => assertEqual(normalizeLabel('Kids Weight (In Kgs) (KILOGRAM)'), 'kids weight'));
test('strip punctuation', () => assertEqual(normalizeLabel('Manufacturer/Importer Address'), 'manufacturer importer address'));
test('collapse spaces', () => assertEqual(normalizeLabel('Sleeve   Length'), 'sleeve length'));

console.log('\n── lookupKey ──');
test('GST exact', () => assertEqual(lookupKey('gst'), 'gst'));
test('HSN Code', () => assertEqual(lookupKey('hsn code'), 'hsnCode'));
test('HSN upper input', () => assertEqual(lookupKey(normalizeLabel('HSN Code')), 'hsnCode'));
test('Net Weight alias', () => assertEqual(lookupKey('net wt'), 'netWeight'));
test('Net Quantity (N) strips paren', () => assertEqual(lookupKey(normalizeLabel('Net Quantity (N)')), 'netQuantity'));
test('Kids Weight full label', () => assertEqual(lookupKey(normalizeLabel('Kids Weight (In Kgs) (KILOGRAM)')), 'kidsWeightKg'));
test('Manufacturer Pincode', () => assertEqual(lookupKey('manufacturer pincode'), 'manufacturerPincode'));
test('Pin Code alias', () => assertEqual(lookupKey(normalizeLabel('Pin Code')), 'manufacturerPincode'));
test('Country of Origin', () => assertEqual(lookupKey('country of origin'), 'countryOfOrigin'));
test('Made In alias', () => assertEqual(lookupKey('made in'), 'countryOfOrigin'));
test('Fabric exact', () => assertEqual(lookupKey('fabric'), 'fabric'));
test('Fabric Material alias', () => assertEqual(lookupKey(normalizeLabel('Fabric Material')), 'fabric'));
test('Cloth Material alias', () => assertEqual(lookupKey(normalizeLabel('Cloth Material')), 'fabric'));
test('Fit/Shape alias slash', () => assertEqual(lookupKey(normalizeLabel('Fit/Shape')), 'fitShape'));
test('Garment Fit alias', () => assertEqual(lookupKey('garment fit'), 'fitShape'));
test('Fit Type alias', () => assertEqual(lookupKey('fit type'), 'fitShape'));
test('Pattern and Print exact', () => assertEqual(lookupKey('pattern and print'), 'patternAndPrint'));
test('Print or Pattern Type alias -> patternAndPrint', () => assertEqual(lookupKey(normalizeLabel('Print or Pattern Type *')), 'patternAndPrint'));
test('Pattern Type exact -> patternType', () => assertEqual(lookupKey('pattern type'), 'patternType'));
test('Garment Pattern Type -> patternType', () => assertEqual(lookupKey('garment pattern type'), 'patternType'));
test('Sleeve Length exact', () => assertEqual(lookupKey('sleeve length'), 'sleeveLength'));
test('Sleeve Styling exact', () => assertEqual(lookupKey('sleeve styling'), 'sleeveStyling'));
test('Sleeve Style alias -> sleeveStyling', () => assertEqual(lookupKey('sleeve style'), 'sleeveStyling'));
test('Type exact', () => assertEqual(lookupKey('type'), 'type'));
test('Garment Type alias -> type', () => assertEqual(lookupKey('garment type'), 'type'));
test('Neck/Collar slash alias -> neckCollar', () => assertEqual(lookupKey(normalizeLabel('Neck/Collar')), 'neckCollar'));
test('Neck Type alias -> neckCollar', () => assertEqual(lookupKey('neck type'), 'neckCollar'));
test('Collar Type alias -> neckCollar', () => assertEqual(lookupKey('collar type'), 'neckCollar'));
test('Neckline alias -> neckCollar', () => assertEqual(lookupKey('neckline'), 'neckCollar'));
test('Surface Styling exact', () => assertEqual(lookupKey('surface styling'), 'surfaceStyling'));
test('Ornamentation alias -> surfaceStyling', () => assertEqual(lookupKey('ornamentation'), 'surfaceStyling'));
test('Garment Length alias', () => assertEqual(lookupKey('garment length'), 'length'));
test('Unknown field returns null', () => assertEqual(lookupKey('foobar xyz'), null));
test('Manufacturer address slash variant', () => assertEqual(lookupKey(normalizeLabel('Manufacturer/Importer Address')), 'manufacturerAddress'));

console.log('\n── Summary ──');
console.log(`Passed: ${passed}  Failed: ${failed}`);
if (failed > 0) process.exit(1);
