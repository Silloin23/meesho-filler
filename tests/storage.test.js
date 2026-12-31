// tests/storage.test.js
// Unit tests for schema migration and template validation logic.
// Pure Node.js - no browser APIs needed.

function generateId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 9);
}

const FIELD_KEYS = [
  'gst','netWeight','hsnCode','netQuantity','genericName','countryOfOrigin','fabric',
  'manufacturerAddress','manufacturerPincode','fitShape','type','length','neckCollar',
  'patternAndPrint','patternType','sleeveLength','sleeveStyling','surfaceStyling'
];

function buildStorageRoot(templates = []) {
  return { schemaVersion: 3, templates };
}

function migrateStorage(root) {
  if (!root || typeof root !== 'object') return buildStorageRoot([]);
  let { schemaVersion = 0, templates = [] } = root;
  if (schemaVersion < 1) {
    templates = templates.map(t => {
      const fields = { ...t.fields };
      for (const key of FIELD_KEYS) { if (!(key in fields)) fields[key] = ''; }
      return { id: t.id || generateId(), name: t.name || 'Migrated', categoryLabel: t.categoryLabel || '', fields, sizes: Array.isArray(t.sizes) ? t.sizes : [], createdAt: t.createdAt || new Date().toISOString(), updatedAt: t.updatedAt || new Date().toISOString() };
    });
    schemaVersion = 1;
  }
  if (schemaVersion < 2) {
    templates = templates.map(t => {
      const fields = { ...t.fields };
      if (!('fitShape' in fields)) fields.fitShape = '';
      return { ...t, fields };
    });
    schemaVersion = 2;
  }
  if (schemaVersion < 3) {
    templates = templates.map(t => {
      const fields = { ...t.fields };
      for (const key of FIELD_KEYS) { if (!(key in fields)) fields[key] = ''; }
      if (t.fields?.pattern) {
        if (!fields.patternType) fields.patternType = t.fields.pattern;
        if (!fields.patternAndPrint) fields.patternAndPrint = t.fields.pattern;
      }
      if (t.fields?.neck && !fields.neckCollar) {
        fields.neckCollar = t.fields.neck;
      }
      return { ...t, fields };
    });
    schemaVersion = 3;
  }
  return { schemaVersion, templates };
}

function validateTemplate(t) {
  if (!t || typeof t !== 'object') return { valid: false, reason: 'Not an object' };
  if (typeof t.id !== 'string' || !t.id) return { valid: false, reason: 'Missing id' };
  if (typeof t.name !== 'string' || !t.name.trim()) return { valid: false, reason: 'Missing name' };
  if (!t.fields || typeof t.fields !== 'object') return { valid: false, reason: 'Missing fields' };
  if (!Array.isArray(t.sizes)) return { valid: false, reason: 'sizes not array' };
  return { valid: true };
}

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); console.log('  ✅ PASS:', name); passed++; }
  catch (e) { console.error('  ❌ FAIL:', name, '-', e.message); failed++; }
}
function assert(c, m) { if (!c) throw new Error(m || 'Failed'); }
function assertEqual(a, b, m) { if (a !== b) throw new Error((m||'') + ` Expected "${b}", got "${a}"`); }

console.log('\n── migrateStorage ──');
test('null returns empty root', () => { const r = migrateStorage(null); assertEqual(r.schemaVersion, 3); assert(Array.isArray(r.templates)); });
test('empty object returns empty root', () => { const r = migrateStorage({}); assertEqual(r.schemaVersion, 3); });
test('v0 migrates to v3 and populates missing fields', () => {
  const old = { schemaVersion: 0, templates: [{ id: 'x', name: 'Old', fields: { gst: '5' } }] };
  const r = migrateStorage(old);
  assertEqual(r.schemaVersion, 3);
  assert(r.templates[0].fields.hsnCode === '', 'Missing field should be empty string');
  assert(r.templates[0].fields.fabric === '', 'Fabric should be initialized');
});
test('v2 migrates to v3 with legacy pattern and neck mapping', () => {
  const v2Root = {
    schemaVersion: 2,
    templates: [{
      id: 'tmpl-2',
      name: 'Legacy Dress',
      fields: {
        gst: '5',
        pattern: 'Floral',
        neck: 'V-Neck',
      }
    }]
  };
  const r = migrateStorage(v2Root);
  assertEqual(r.schemaVersion, 3);
  assertEqual(r.templates[0].fields.patternAndPrint, 'Floral');
  assertEqual(r.templates[0].fields.patternType, 'Floral');
  assertEqual(r.templates[0].fields.neckCollar, 'V-Neck');
  assertEqual(r.templates[0].fields.fabric, '');
  assertEqual(r.templates[0].fields.type, '');
  assertEqual(r.templates[0].fields.sleeveStyling, '');
  assertEqual(r.templates[0].fields.surfaceStyling, '');
});
test('v3 not re-migrated', () => {
  const root = buildStorageRoot([{ id: 'a', name: 'T', fields: { fabric: 'Cotton' }, sizes: [], createdAt: '', updatedAt: '' }]);
  const r = migrateStorage(root);
  assertEqual(r.schemaVersion, 3);
  assertEqual(r.templates[0].fields.fabric, 'Cotton');
});

console.log('\n── validateTemplate ──');
test('valid template', () => {
  const t = { id: 'abc', name: 'Test', fields: {}, sizes: [] };
  assert(validateTemplate(t).valid);
});
test('missing id', () => assert(!validateTemplate({ name: 'T', fields: {}, sizes: [] }).valid));
test('missing name', () => assert(!validateTemplate({ id: 'x', name: '', fields: {}, sizes: [] }).valid));
test('non-object fields', () => assert(!validateTemplate({ id: 'x', name: 'T', fields: null, sizes: [] }).valid));
test('sizes not array', () => assert(!validateTemplate({ id: 'x', name: 'T', fields: {}, sizes: 'bad' }).valid));
test('null template', () => assert(!validateTemplate(null).valid));

console.log('\n── Template name validation ──');
function validateName(name) {
  if (typeof name !== 'string') return { valid: false };
  const t = name.trim();
  if (!t) return { valid: false, reason: 'Empty' };
  if (t.length > 80) return { valid: false, reason: 'Too long' };
  if (/[<>"'`]/.test(t)) return { valid: false, reason: 'Invalid chars' };
  return { valid: true };
}
test('valid name', () => assert(validateName('Kids T-Shirt').valid));
test('empty name', () => assert(!validateName('').valid));
test('whitespace-only', () => assert(!validateName('   ').valid));
test('too long', () => assert(!validateName('a'.repeat(81)).valid));
test('XSS chars', () => assert(!validateName('<script>').valid));

console.log('\n── Summary ──');
console.log(`Passed: ${passed}  Failed: ${failed}`);
if (failed > 0) process.exit(1);
