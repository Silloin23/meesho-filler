// tests/validation.test.js
// Unit tests for import payload validation.

const MAX_IMPORT_BYTES = 500 * 1024;

function validateImportPayload(rawString) {
  if (typeof rawString !== 'string') return { valid: false, reason: 'Not string' };
  const bytes = Buffer.byteLength(rawString, 'utf8');
  if (bytes > MAX_IMPORT_BYTES) return { valid: false, reason: 'Too large: ' + bytes };
  let parsed;
  try { parsed = JSON.parse(rawString); } catch (e) { return { valid: false, reason: 'JSON error: ' + e.message }; }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return { valid: false, reason: 'Must be object' };
  return { valid: true, data: parsed };
}

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); console.log('  ✅ PASS:', name); passed++; }
  catch (e) { console.error('  ❌ FAIL:', name, '-', e.message); failed++; }
}
function assert(c, m) { if (!c) throw new Error(m || 'Failed'); }

console.log('\n── validateImportPayload ──');
test('valid JSON object', () => assert(validateImportPayload('{"schemaVersion":1,"templates":[]}').valid));
test('invalid JSON', () => assert(!validateImportPayload('{bad json}').valid));
test('JSON array rejected', () => assert(!validateImportPayload('[1,2,3]').valid));
test('null rejected', () => assert(!validateImportPayload(null).valid));
test('too large payload', () => {
  const big = '{"a":"' + 'x'.repeat(MAX_IMPORT_BYTES) + '"}';
  assert(!validateImportPayload(big).valid);
});
test('string rejected', () => assert(!validateImportPayload('"hello"').valid));
test('exact valid structure', () => {
  const r = validateImportPayload(JSON.stringify({ schemaVersion: 1, templates: [{ id: 'a', name: 'T', fields: {}, sizes: [] }] }));
  assert(r.valid && Array.isArray(r.data.templates));
});

console.log('\n── isMeeshoCatalogPage ──');
function isMeeshoCatalogPage(url) {
  if (!url) return false;
  try {
    const u = new URL(url);
    if (u.hostname !== 'supplier.meesho.com') return false;
    return u.pathname.includes('/cataloging/') || u.pathname.includes('/catalogs/');
  } catch { return false; }
}
test('valid catalog URL', () => assert(isMeeshoCatalogPage('https://supplier.meesho.com/panel/v3/new/cataloging/abc/catalogs/single/add')));
test('non-meesho URL', () => assert(!isMeeshoCatalogPage('https://www.google.com')));
test('meesho but wrong path', () => assert(!isMeeshoCatalogPage('https://supplier.meesho.com/dashboard')));
test('empty string', () => assert(!isMeeshoCatalogPage('')));
test('null', () => assert(!isMeeshoCatalogPage(null)));

console.log('\n── Summary ──');
console.log(`Passed: ${passed}  Failed: ${failed}`);
if (failed > 0) process.exit(1);
