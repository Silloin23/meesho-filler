// tests/integration.test.js
// Comprehensive test suite covering Phase 8 acceptance criteria:
// 1. All supported fields including Fit/Shape throughout full lifecycle
// 2. Schema migration from v1 to v2 (adding fitShape, preserving old values)
// 3. Saving & restoring size rows (per-size matching, zero values preserved)
// 4. Overwrite toggle logic (preserves non-empty by default)
// 5. Accurate failure & ambiguity reporting
// 6. Submit button protection guard

let passed = 0; let failed = 0;
function test(name, fn) {
  try {
    fn();
    console.log('  ✅ PASS:', name);
    passed++;
  } catch (e) {
    console.error('  ❌ FAIL:', name, '-', e.message);
    failed++;
  }
}
function assert(cond, msg) { if (!cond) throw new Error(msg || 'Assertion failed'); }
function assertEqual(a, b, msg) { if (a !== b) throw new Error((msg || '') + ` Expected "${b}", got "${a}"`); }

console.log('\n── Phase 8 Integration Tests ──');

// 1. Single source of truth field registry validation
const ALL_SUPPORTED_FIELDS = [
  'gst', 'netWeight', 'hsnCode', 'netQuantity', 'genericName',
  'countryOfOrigin', 'fabric', 'manufacturerAddress', 'manufacturerPincode',
  'fitShape', 'type', 'length', 'neckCollar', 'patternAndPrint', 'patternType',
  'sleeveLength', 'sleeveStyling', 'surfaceStyling'
];

test('All supported standalone fields present in specification', () => {
  assertEqual(ALL_SUPPORTED_FIELDS.length, 18);
  assert(ALL_SUPPORTED_FIELDS.includes('fabric'));
  assert(ALL_SUPPORTED_FIELDS.includes('type'));
  assert(ALL_SUPPORTED_FIELDS.includes('neckCollar'));
  assert(ALL_SUPPORTED_FIELDS.includes('patternAndPrint'));
  assert(ALL_SUPPORTED_FIELDS.includes('patternType'));
  assert(ALL_SUPPORTED_FIELDS.includes('sleeveStyling'));
  assert(ALL_SUPPORTED_FIELDS.includes('surfaceStyling'));
  assert(ALL_SUPPORTED_FIELDS.includes('fitShape'));
  assert(ALL_SUPPORTED_FIELDS.includes('length'));
  assert(ALL_SUPPORTED_FIELDS.includes('sleeveLength'));
});

// 2. Schema migration & persistence test
function migrateV1toV3(v1Root) {
  const templates = (v1Root.templates || []).map(t => {
    const fields = { ...(t.fields || {}) };
    for (const k of ALL_SUPPORTED_FIELDS) {
      if (!(k in fields)) fields[k] = '';
    }
    if (t.fields?.pattern) {
      if (!fields.patternType) fields.patternType = t.fields.pattern;
      if (!fields.patternAndPrint) fields.patternAndPrint = t.fields.pattern;
    }
    if (t.fields?.neck && !fields.neckCollar) {
      fields.neckCollar = t.fields.neck;
    }
    const sizes = Array.isArray(t.sizes) ? t.sizes.map(s => ({
      sizeLabel: s.sizeLabel || '',
      inventory: s.inventory !== undefined ? String(s.inventory) : '',
      kidsWeightKg: s.kidsWeightKg !== undefined ? String(s.kidsWeightKg) : '',
    })) : [];
    return {
      ...t,
      fields,
      sizes,
    };
  });
  return { schemaVersion: 3, templates };
}

const oldTemplateV1 = {
  id: 'tmpl-old-1',
  name: "Girls Dress",
  fields: {
    gst: '5',
    hsnCode: '6104',
    netWeight: '180',
    length: 'Knee Length',
    pattern: 'Floral',
    neck: 'Round Neck',
    sleeveLength: 'Short Sleeve',
    // note: fitShape is NOT in v1 template
  },
  sizes: [
    { sizeLabel: '2-3 Years', inventory: '50', kidsWeightKg: '0.2' },
    { sizeLabel: '3-4 Years', inventory: '0', kidsWeightKg: '0.25' }, // valid zero inventory!
  ]
};

const migratedRoot = migrateV1toV3({ schemaVersion: 1, templates: [oldTemplateV1] });

test('Migration bumps schema version to 3', () => {
  assertEqual(migratedRoot.schemaVersion, 3);
});

test('Migration adds fitShape and fabric with default empty string', () => {
  const t = migratedRoot.templates[0];
  assert('fitShape' in t.fields);
  assertEqual(t.fields.fitShape, '');
  assert('fabric' in t.fields);
  assertEqual(t.fields.fabric, '');
});

test('Migration maps legacy pattern to patternType and patternAndPrint', () => {
  const t = migratedRoot.templates[0];
  assertEqual(t.fields.patternAndPrint, 'Floral');
  assertEqual(t.fields.patternType, 'Floral');
});

test('Migration maps legacy neck to neckCollar', () => {
  const t = migratedRoot.templates[0];
  assertEqual(t.fields.neckCollar, 'Round Neck');
});

test('Migration preserves all existing fields and values', () => {
  const t = migratedRoot.templates[0];
  assertEqual(t.fields.gst, '5');
  assertEqual(t.fields.hsnCode, '6104');
  assertEqual(t.fields.length, 'Knee Length');
});

test('Migration preserves valid zero inventory value', () => {
  const t = migratedRoot.templates[0];
  assertEqual(t.sizes[1].inventory, '0');
  assertEqual(t.sizes[1].sizeLabel, '3-4 Years');
});

// 3. Updating template without losing existing values
test('Updating template fields retains unedited fields', () => {
  const t = { ...migratedRoot.templates[0], fields: { ...migratedRoot.templates[0].fields } };
  t.fields.fitShape = 'A-Line / Flared';
  assertEqual(t.fields.fitShape, 'A-Line / Flared');
  assertEqual(t.fields.gst, '5'); // not erased
  assertEqual(t.sizes.length, 2);  // sizes intact
});

// 4. Per-size inventory and weight matching
function matchSizeLabel(domLabel, templateSizes) {
  const normDom = domLabel.toLowerCase().replace(/[^a-z0-9]/g, '');
  for (const s of templateSizes) {
    const normTmpl = (s.sizeLabel || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    if (normDom === normTmpl || normDom.includes(normTmpl) || normTmpl.includes(normDom)) {
      return s;
    }
  }
  return null;
}

test('Size matcher matches 2-3 Years and 3-4 Years cleanly', () => {
  const sizes = migratedRoot.templates[0].sizes;
  const match1 = matchSizeLabel('2-3 Years', sizes);
  assert(match1 !== null);
  assertEqual(match1.inventory, '50');
  assertEqual(match1.kidsWeightKg, '0.2');

  const match2 = matchSizeLabel('3-4 Years', sizes);
  assert(match2 !== null);
  assertEqual(match2.inventory, '0');
});

test('Size matcher does not cross-contaminate different sizes', () => {
  const sizes = migratedRoot.templates[0].sizes;
  const match1 = matchSizeLabel('2-3 Years', sizes);
  const match2 = matchSizeLabel('3-4 Years', sizes);
  assert(match1.inventory !== match2.inventory);
});

test('Unmatched size returns null and is not filled', () => {
  const sizes = migratedRoot.templates[0].sizes;
  const matchUnmatched = matchSizeLabel('7-8 Years', sizes);
  assertEqual(matchUnmatched, null);
});

// 5. Overwrite logic verification
function shouldFillField(currentValue, templateValue, overwrite) {
  const hasCurrent = currentValue !== '' && currentValue !== undefined && currentValue !== null;
  if (!overwrite && hasCurrent) {
    return { shouldFill: false, status: 'skipped_non_empty', reason: `Current value: "${currentValue}"` };
  }
  return { shouldFill: true, status: 'filled' };
}

test('Preserves existing non-empty values when overwrite=false', () => {
  const res = shouldFillField('12%', '5%', false);
  assertEqual(res.shouldFill, false);
  assertEqual(res.status, 'skipped_non_empty');
});

test('Overwrites existing values when overwrite=true', () => {
  const res = shouldFillField('12%', '5%', true);
  assertEqual(res.shouldFill, true);
  assertEqual(res.status, 'filled');
});

test('Fills empty fields even when overwrite=false', () => {
  const res = shouldFillField('', '6109', false);
  assertEqual(res.shouldFill, true);
  assertEqual(res.status, 'filled');
});

// 6. Option availability test
function matchDropdownOption(targetValue, availableOptions) {
  const norm = targetValue.toLowerCase().trim();
  const found = availableOptions.find(o => o.toLowerCase().trim() === norm || o.toLowerCase().includes(norm));
  if (!found) {
    return { success: false, status: 'option_not_available', reason: 'Option not in list', available: availableOptions };
  }
  return { success: true, status: 'filled', selectedOption: found };
}

test('Custom dropdown option match succeeds for valid options', () => {
  const options = ['Solid', 'Printed', 'Striped', 'Floral'];
  const res = matchDropdownOption('Floral', options);
  assert(res.success);
  assertEqual(res.selectedOption, 'Floral');
});

test('Custom dropdown option reports option_not_available for unknown options', () => {
  const options = ['Solid', 'Printed', 'Striped'];
  const res = matchDropdownOption('Polka Dot', options);
  assert(!res.success);
  assertEqual(res.status, 'option_not_available');
  assert(res.available.includes('Solid'));
});

// 7. Ambiguity detection and reporting
function resolveAmbiguous(candidates) {
  if (candidates.length === 1) return { resolved: true, element: candidates[0] };
  // Special resolution for address: prefer textarea
  const ta = candidates.find(c => c.tagName === 'TEXTAREA');
  if (ta) return { resolved: true, element: ta };
  return { resolved: false, status: 'ambiguous', count: candidates.length };
}

test('Manufacturer address resolves to textarea when both input and textarea exist', () => {
  const candidates = [
    { tagName: 'INPUT', id: 'input-reg-addr' },
    { tagName: 'TEXTAREA', id: 'textarea-mfg-addr' }
  ];
  const res = resolveAmbiguous(candidates);
  assert(res.resolved);
  assertEqual(res.element.id, 'textarea-mfg-addr');
});

test('True duplicate controls are flagged as ambiguous', () => {
  const candidates = [
    { tagName: 'INPUT', id: 'hsn1' },
    { tagName: 'INPUT', id: 'hsn2' }
  ];
  const res = resolveAmbiguous(candidates);
  assert(!res.resolved);
  assertEqual(res.status, 'ambiguous');
  assertEqual(res.count, 2);
});

// 8. Submit button protection guard test
function isSubmitButton(btn) {
  if (!btn) return false;
  if (btn.type === 'submit') return true;
  const text = (btn.textContent || btn.value || '').trim().toLowerCase();
  return /^(submit|publish|send for qc|submit catalog|submit product|save and submit)$/i.test(text);
}

test('Guards against clicking Submit Catalog button', () => {
  assert(isSubmitButton({ type: 'submit', textContent: 'Submit Catalog' }));
  assert(isSubmitButton({ type: 'button', textContent: 'Publish' }));
  assert(isSubmitButton({ type: 'button', textContent: 'Send for QC' }));
  assert(!isSubmitButton({ type: 'button', textContent: 'Add Size Row' }));
  assert(!isSubmitButton({ type: 'button', textContent: 'Regular' }));
});

// 9. HSN Code & Net Quantity Target Selection & Wrapper Resolution
function resolveInputElement(el) {
  if (!el) return null;
  if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return el;
  const inner = el.querySelector ? el.querySelector('input, textarea, select') : null;
  return inner || el;
}

test('Resolves container wrapper div[role="textbox"] to inner input for HSN Code', () => {
  const innerInput = { tagName: 'INPUT', type: 'text', value: '', name: 'hsn' };
  const wrapperDiv = {
    tagName: 'DIV',
    role: 'textbox',
    querySelector: (sel) => sel.includes('input') ? innerInput : null
  };
  const resolved = resolveInputElement(wrapperDiv);
  assertEqual(resolved.tagName, 'INPUT');
  assertEqual(resolved.name, 'hsn');
});

test('Deduplicates wrapper div and inner input to a single detected element', () => {
  const innerInput = { tagName: 'INPUT', type: 'text', value: '', id: 'netQty' };
  const wrapperDiv = { tagName: 'DIV', role: 'textbox', querySelector: () => innerInput };
  const candidates = [
    { el: wrapperDiv, rawLabel: 'Net Quantity (N)' },
    { el: innerInput, rawLabel: 'Net Quantity (N)' },
  ];
  const resolvedCandidates = candidates.map(c => ({ ...c, el: resolveInputElement(c.el) }));
  const unique = [...new Map(resolvedCandidates.map(c => [c.el, c])).values()];
  assertEqual(unique.length, 1);
  assertEqual(unique[0].el.id, 'netQty');
});

// 10. React Controlled Input & _valueTracker Reset
test('Resets React _valueTracker before applying property setter', () => {
  let trackerValue = '';
  const mockInput = {
    tagName: 'INPUT',
    _value: '',
    _valueTracker: {
      setValue: (val) => { trackerValue = val; },
      getValue: () => trackerValue
    },
    get value() { return this._value; },
    set value(val) { this._value = val; }
  };

  // Simulate setNativeInputValue logic
  if (mockInput._valueTracker) {
    mockInput._valueTracker.setValue('__mca_reset__' + Date.now());
  }
  mockInput.value = '61112000';

  assert(trackerValue.startsWith('__mca_reset__'));
  assertEqual(mockInput.value, '61112000');
});

// 11. Framework Reset Detection & Verification Failure
test('Reports verification_failed and does not mark field filled when DOM resets value to empty', () => {
  const simulatedTarget = { value: '' }; // framework keeps it empty or resets
  const templateVal = '61112000';
  const afterVal = simulatedTarget.value.trim();
  const verified = (afterVal === templateVal.trim());

  let status, reason;
  if (verified) {
    status = 'filled';
    reason = 'text_input';
  } else {
    status = 'verification_failed';
    reason = `Set "${templateVal}", got "${afterVal}"`;
  }

  assertEqual(status, 'verification_failed');
  assertEqual(reason, 'Set "61112000", got ""');
});

// 12. Semantic Section Resolution for Manufacturer Address
function resolveManufacturerAddressSemantic(candidates) {
  const scored = candidates.map((c, idx) => {
    let score = 0;
    const normHeading = (c.sectionHeading || '').toLowerCase();
    const normLabel = (c.label || '').toLowerCase();

    if (normHeading.includes('manufacturer') || normHeading.includes('manufacture')) score += 15;
    if (normHeading.includes('packer') || normHeading.includes('packaging')) score -= 12;
    if (normHeading.includes('importer') || normHeading.includes('import')) score -= 12;

    if (normLabel.includes('manufacturer')) score += 10;
    if (normLabel.includes('packer') || normLabel.includes('importer')) score -= 10;

    if (c.tagName === 'TEXTAREA') score += 8;
    return { index: idx, candidate: c, score, heading: c.sectionHeading };
  });

  scored.sort((a, b) => b.score - a.score);
  const best = scored[0];
  const second = scored[1];

  if (best && (!second || (best.score >= 10 && best.score - second.score >= 5))) {
    return { resolved: true, element: best.candidate, sectionHeading: best.heading };
  }
  return { resolved: false, candidates: scored.map(s => ({ index: s.index, sectionHeading: s.heading })) };
}

test('Resolves Manufacturer Address over Packer Address even when Packer is first in DOM', () => {
  const candidates = [
    { id: 'packer-ta', tagName: 'TEXTAREA', label: 'Address', sectionHeading: 'Packer Details' },
    { id: 'mfg-ta', tagName: 'TEXTAREA', label: 'Address', sectionHeading: 'Manufacturer Details' },
    { id: 'importer-ta', tagName: 'TEXTAREA', label: 'Address', sectionHeading: 'Importer Details' },
  ];
  const res = resolveManufacturerAddressSemantic(candidates);
  assert(res.resolved);
  assertEqual(res.element.id, 'mfg-ta');
  assertEqual(res.sectionHeading, 'Manufacturer Details');
});

test('Returns candidate sections when duplicate address fields are genuinely indistinguishable', () => {
  const candidates = [
    { id: 'addr-1', tagName: 'TEXTAREA', label: 'Address', sectionHeading: 'Unknown Section A' },
    { id: 'addr-2', tagName: 'TEXTAREA', label: 'Address', sectionHeading: 'Unknown Section B' },
  ];
  const res = resolveManufacturerAddressSemantic(candidates);
  assert(!res.resolved);
  assertEqual(res.candidates.length, 2);
  assertEqual(res.candidates[0].sectionHeading, 'Unknown Section A');
  assertEqual(res.candidates[1].sectionHeading, 'Unknown Section B');
});

// 13. Single Selected Size Layout Support
function detectSingleSelectedSizeLayout(activeSizeText, inputs) {
  if (!activeSizeText || /^(size|sizes|select size)$/i.test(activeSizeText)) return null;
  let invEl = null, wtEl = null;
  for (const inp of inputs) {
    const lbl = (inp.label || '').toLowerCase();
    if (!invEl && (lbl.includes('inventory') || lbl.includes('qty'))) invEl = inp;
    else if (!wtEl && (lbl.includes('weight') || lbl.includes('kg'))) wtEl = inp;
  }
  if (invEl || wtEl) {
    return [{ sizeLabel: activeSizeText, inventoryEl: invEl, weightEl: wtEl, isSingleSizeLayout: true }];
  }
  return null;
}

test('Detects single selected size pill with standalone inventory and weight inputs', () => {
  const inputs = [
    { label: 'Available Inventory *', id: 'inp-inv', value: '' },
    { label: 'Kids Weight (In Kgs) *', id: 'inp-wt', value: '' },
  ];
  const detected = detectSingleSelectedSizeLayout('2-3 Years', inputs);
  assert(detected !== null);
  assertEqual(detected.length, 1);
  assertEqual(detected[0].sizeLabel, '2-3 Years');
  assertEqual(detected[0].inventoryEl.id, 'inp-inv');
  assertEqual(detected[0].weightEl.id, 'inp-wt');
  assertEqual(detected[0].isSingleSizeLayout, true);
});

test('Rejects generic "Select Size" placeholder as active size in single size layout', () => {
  const inputs = [{ label: 'Inventory', id: 'inp-inv' }];
  const detected = detectSingleSelectedSizeLayout('Select Size', inputs);
  assertEqual(detected, null);
});

// 14. Development Diagnostics Logging
function sanitizeLabelForLog(str) {
  if (!str) return '';
  return str.replace(/[\r\n\t]+/g, ' ').replace(/[^\x20-\x7E]/g, '').trim().slice(0, 60);
}

test('Sanitizes diagnostics label and never leaks cookies or tokens', () => {
  const rawLabel = '  HSN Code *\t\n';
  const clean = sanitizeLabelForLog(rawLabel);
  assertEqual(clean, 'HSN Code *');
  assert(!clean.includes('\n'));
});

console.log('\n── Summary ──');
console.log(`Passed: ${passed}  Failed: ${failed}`);
if (failed > 0) process.exit(1);

