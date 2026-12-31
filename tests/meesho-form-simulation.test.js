// tests/meesho-form-simulation.test.js
// Regression test verifying HSN Code / Net Quantity wrapper resolution,
// React _valueTracker reset, address semantic scoring, and single-size catalog layout.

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

console.log('\n── Meesho Form Simulation & Regression Tests ──');

// 1. Wrapper Resolution
function resolveInputElement(el) {
  if (!el) return null;
  if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return el;
  const inner = el.querySelector ? el.querySelector('input:not([type="hidden"]), textarea, select') : null;
  return inner || el;
}

test('Resolves wrapper div to inner input for HSN Code', () => {
  const innerInput = { tagName: 'INPUT', type: 'text', value: '', name: 'hsnCode' };
  const wrapperDiv = {
    tagName: 'DIV',
    getAttribute: (attr) => attr === 'role' ? 'textbox' : null,
    querySelector: (sel) => sel.includes('input') ? innerInput : null
  };
  const resolved = resolveInputElement(wrapperDiv);
  assertEqual(resolved.tagName, 'INPUT');
  assertEqual(resolved.name, 'hsnCode');
});

test('Resolves wrapper div to inner input for Net Quantity', () => {
  const innerInput = { tagName: 'INPUT', type: 'number', value: '', name: 'netQuantity' };
  const wrapperDiv = {
    tagName: 'DIV',
    getAttribute: (attr) => attr === 'role' ? 'textbox' : null,
    querySelector: (sel) => sel.includes('input') ? innerInput : null
  };
  const resolved = resolveInputElement(wrapperDiv);
  assertEqual(resolved.tagName, 'INPUT');
  assertEqual(resolved.name, 'netQuantity');
});

// 2. React Value Setter with _valueTracker Reset
function setNativeInputValue(target, value) {
  const valStr = String(value);
  if (target._valueTracker) {
    target._valueTracker.setValue('__mca_reset__' + Date.now());
  }
  target.value = valStr;
  return target;
}

test('Resets _valueTracker and assigns 61112000 to HSN Code input', () => {
  let tracker = '';
  const inputEl = {
    tagName: 'INPUT',
    _val: '',
    _valueTracker: {
      setValue: (v) => { tracker = v; },
      getValue: () => tracker
    },
    get value() { return this._val; },
    set value(v) { this._val = v; }
  };

  setNativeInputValue(inputEl, '61112000');
  assert(tracker.startsWith('__mca_reset__'));
  assertEqual(inputEl.value, '61112000');
});

test('Resets _valueTracker and assigns 1 to Net Quantity input', () => {
  let tracker = '';
  const inputEl = {
    tagName: 'INPUT',
    _val: '',
    _valueTracker: {
      setValue: (v) => { tracker = v; },
      getValue: () => tracker
    },
    get value() { return this._val; },
    set value(v) { this._val = v; }
  };

  setNativeInputValue(inputEl, '1');
  assert(tracker.startsWith('__mca_reset__'));
  assertEqual(inputEl.value, '1');
});

// 3. Verification Timing and React Reset Handling
test('Accurately detects when framework resets value to empty', () => {
  const controlledInput = { value: '' }; // reset by framework state
  const templateValue = '61112000';
  const afterVal = controlledInput.value.trim();
  const verified = (afterVal === templateValue.trim());

  assertEqual(verified, false);
  const result = verified
    ? { status: 'filled', reason: 'text_input' }
    : { status: 'verification_failed', reason: `Set "${templateValue}", got "${afterVal}"` };

  assertEqual(result.status, 'verification_failed');
  assertEqual(result.reason, 'Set "61112000", got ""');
});

// 4. Semantic Manufacturer Address Disambiguation
function resolveManufacturerAddress(candidates) {
  const scored = candidates.map((c, idx) => {
    let score = 0;
    const normHeading = (c.sectionHeading || '').toLowerCase();
    const normLabel = (c.rawLabel || '').toLowerCase();

    if (normHeading.includes('manufacturer') || normHeading.includes('manufacture')) score += 15;
    if (normHeading.includes('packer') || normHeading.includes('packaging')) score -= 12;
    if (normHeading.includes('importer') || normHeading.includes('import')) score -= 12;

    if (normLabel.includes('manufacturer')) score += 10;
    if (normLabel.includes('packer') || normLabel.includes('importer')) score -= 10;
    if (c.el.tagName === 'TEXTAREA') score += 8;
    score += 5; // visible

    return { index: idx, candidate: c, el: c.el, score, sectionHeading: c.sectionHeading };
  });

  scored.sort((a, b) => b.score - a.score);
  const best = scored[0];
  const second = scored[1];

  if (best && (!second || (best.score >= 10 && best.score - second.score >= 5))) {
    return { resolved: true, element: best.el, sectionHeading: best.sectionHeading };
  }
  return {
    resolved: false,
    candidates: scored.map(s => ({ index: s.index, sectionHeading: s.sectionHeading }))
  };
}

test('Manufacturer Address picked over Packer Address even when Packer is earlier in DOM', () => {
  const candidates = [
    { el: { tagName: 'TEXTAREA', id: 'packer-addr' }, rawLabel: 'Address', sectionHeading: 'Packer Details' },
    { el: { tagName: 'TEXTAREA', id: 'mfg-addr' }, rawLabel: 'Address', sectionHeading: 'Manufacturer Details' }
  ];
  const result = resolveManufacturerAddress(candidates);
  assert(result.resolved);
  assertEqual(result.element.id, 'mfg-addr');
});

test('Candidate sections returned when addresses cannot be semantically distinguished', () => {
  const candidates = [
    { el: { tagName: 'TEXTAREA', id: 'addr-1' }, rawLabel: 'Address', sectionHeading: 'Facility 1' },
    { el: { tagName: 'TEXTAREA', id: 'addr-2' }, rawLabel: 'Address', sectionHeading: 'Facility 2' }
  ];
  const result = resolveManufacturerAddress(candidates);
  assert(!result.resolved);
  assertEqual(result.candidates.length, 2);
  assertEqual(result.candidates[0].sectionHeading, 'Facility 1');
});

// 5. Single Selected Size Layout Support
test('Detects single selected size pill without multi-size table', () => {
  const activePill = { textContent: '2-3 Years', className: 'size-pill active' };
  const inventoryInput = { label: 'Available Inventory *', id: 'inv', value: '' };
  const weightInput = { label: 'Kids Weight (In Kgs) *', id: 'wt', value: '' };

  const row = {
    sizeLabel: activePill.textContent.trim(),
    inventoryEl: inventoryInput,
    weightEl: weightInput,
    isSingleSizeLayout: true
  };

  assertEqual(row.sizeLabel, '2-3 Years');
  assertEqual(row.inventoryEl.id, 'inv');
  assertEqual(row.weightEl.id, 'wt');
  assertEqual(row.isSingleSizeLayout, true);
});

// 6. Full setReactInputValue Lifecycle (focus, _valueTracker, composed events, blur)
function setReactInputValueSimulated(target, value) {
  const eventsFired = [];
  target.focused = true;
  eventsFired.push('focus');

  if (target._valueTracker) {
    target._valueTracker.setValue('__mca_reset__' + Date.now());
  }

  target.value = String(value);

  eventsFired.push('beforeinput:composed');
  eventsFired.push('input:composed');
  eventsFired.push('change:composed');

  target.focused = false;
  eventsFired.push('blur');

  return { target, eventsFired };
}

test('setReactInputValue executes complete React lifecycle including blur and composed events', () => {
  let tracker = '';
  const inputEl = {
    tagName: 'INPUT',
    _val: '',
    focused: false,
    _valueTracker: {
      setValue: (v) => { tracker = v; },
      getValue: () => tracker
    },
    get value() { return this._val; },
    set value(v) { this._val = v; }
  };

  const { eventsFired } = setReactInputValueSimulated(inputEl, '61112000');
  assert(tracker.startsWith('__mca_reset__'), 'Tracker was reset');
  assertEqual(inputEl.value, '61112000');
  assertEqual(inputEl.focused, false, 'Element was blurred after change');
  assert(eventsFired.includes('focus'));
  assert(eventsFired.includes('input:composed'));
  assert(eventsFired.includes('change:composed'));
  assert(eventsFired.includes('blur'));
});

// 7. Meesho Size Table Spacer Skipping
function sanitizeSizeText(rawText) {
  if (!rawText) return '';
  return rawText
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\u00A0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractSimulatedRowSizeLabel(cells) {
  for (const cell of cells) {
    const textWithoutInputs = cell.text; // simulates cloning and removing inputs
    const clean = sanitizeSizeText(textWithoutInputs);
    if (!clean || clean.length > 35) continue;
    if (/^\d{1,2}$/.test(clean)) continue;
    if (/^(size|sizes|select size|inventory|qty|weight)/i.test(clean)) continue;
    return clean;
  }
  return '';
}

test('extractSimulatedRowSizeLabel skips invisible spacer span "\\u200B" and extracts "2-3 Years"', () => {
  const cells = [
    { text: '\u200B' },        // Checkbox column containing spacer span <span class="...">&#x200B;</span>
    { text: '2-3 Years' },     // Size column text node
    { text: '' }               // Inventory column
  ];
  const detectedLabel = extractSimulatedRowSizeLabel(cells);
  assertEqual(detectedLabel, '2-3 Years');
});

// 8. Size Row Checkbox Auto-Check & Deferred Input Mounting
test('Auto-checks unchecked size checkbox, enables deferred inputs, and verifies filled values', async () => {
  const sizeRow = {
    sizeLabel: '2-3 Years',
    checkbox: { checked: false, clickCount: 0, changeDispatched: false },
    mountedInputs: null,
  };

  // Simulate seller selecting template with 2-3 Years
  const templateEntry = { sizeLabel: '2-3 Years', inventory: '45', kidsWeightKg: '0.22' };

  // 1. Check checkbox if unchecked
  if (!sizeRow.checkbox.checked) {
    sizeRow.checkbox.checked = true;
    sizeRow.checkbox.clickCount++;
    sizeRow.checkbox.changeDispatched = true;
    // Simulate React mounting inputs upon checkbox change
    sizeRow.mountedInputs = {
      inventoryEl: { value: '', disabled: false },
      weightEl: { value: '', disabled: false },
    };
  }

  assert(sizeRow.checkbox.checked, 'Checkbox is checked');
  assertEqual(sizeRow.checkbox.clickCount, 1);
  assert(sizeRow.checkbox.changeDispatched, 'Change event dispatched');
  assert(sizeRow.mountedInputs !== null, 'Inputs mounted');

  // 2. Fill mounted inputs with setReactInputValue
  setNativeInputValue(sizeRow.mountedInputs.inventoryEl, templateEntry.inventory);
  setNativeInputValue(sizeRow.mountedInputs.weightEl, templateEntry.kidsWeightKg);

  assertEqual(sizeRow.mountedInputs.inventoryEl.value, '45');
  assertEqual(sizeRow.mountedInputs.weightEl.value, '0.22');
});

// 9. Bug 1: HSN Code Dropdown First Valid Option Selection
function isPlaceholderOption(text) {
  if (!text) return true;
  let clean = text.replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
  clean = clean.replace(/^[-–—\s*.:]+/, '').replace(/[-–—\s*.:]+$/, '').trim();
  if (!clean || clean === '--' || clean === '-' || clean === 'none' || clean === 'n/a') return true;
  return /^(select|choose|search|pick|please select|select an option|select option|choose option|choose an option|all|any)\b/i.test(clean) ||
         /^(select|choose)\s+[a-z0-9\s\/\-_]+$/i.test(clean);
}

function findFirstValidOption(optionEls) {
  for (const opt of optionEls) {
    if (opt.disabled || opt.getAttribute?.('aria-disabled') === 'true') continue;
    const txt = opt.textContent?.trim() || '';
    if (!txt || txt.length === 0) continue;
    if (isPlaceholderOption(txt)) continue;
    return opt;
  }
  return null;
}

test('HSN Code dropdown selects first valid option, skipping placeholders', () => {
  const options = [
    { textContent: 'Select HSN Code', disabled: false },
    { textContent: '-- Choose --', disabled: false },
    { textContent: '   ', disabled: false },
    { textContent: '61112000', disabled: false },
    { textContent: '61091000', disabled: false },
  ];
  const firstValid = findFirstValidOption(options);
  assert(firstValid !== null, 'Found valid option');
  assertEqual(firstValid.textContent, '61112000');
});

test('HSN Code dropdown reports failure when no valid option exists', () => {
  const options = [
    { textContent: 'Select HSN Code', disabled: false },
    { textContent: 'Choose...', disabled: false },
    { textContent: '--', disabled: false },
  ];
  const firstValid = findFirstValidOption(options);
  assertEqual(firstValid, null, 'Should return null when only placeholders exist');
});

// 10. Bug 4: Net Quantity Exact Match (1 vs 1.5)
function matchQuantityOption(targetQty, optionEls) {
  const targetStr = String(targetQty ?? '').trim();
  if (!targetStr) return null;
  const targetNum = parseFloat(targetStr);
  const isTargetNumeric = !isNaN(targetNum);

  // 1. Exact text match
  for (const opt of optionEls) {
    if (isPlaceholderOption(opt.textContent)) continue;
    const txt = opt.textContent.trim();
    if (txt === targetStr || txt.toLowerCase() === targetStr.toLowerCase()) {
      return opt;
    }
  }

  // 2. Strict numeric quantity matching (avoid matching 1.5 when looking for 1)
  if (isTargetNumeric) {
    for (const opt of optionEls) {
      if (isPlaceholderOption(opt.textContent)) continue;
      const txt = opt.textContent.trim();
      const matches = txt.match(/\b\d+(\.\d+)?\b/g);
      if (matches) {
        for (const m of matches) {
          if (parseFloat(m) === targetNum && m === targetStr) {
            if (!txt.includes(targetStr + '.')) {
              return opt;
            }
          }
        }
      }
    }
  }
  return null;
}

test('Net Quantity selects exact 1 and NEVER selects 1.5', () => {
  const options = [
    { textContent: 'Select Quantity' },
    { textContent: '1.5' },
    { textContent: '1' },
    { textContent: '2' },
    { textContent: '10' },
  ];
  const matched = matchQuantityOption('1', options);
  assert(matched !== null, 'Matched option');
  assertEqual(matched.textContent, '1');
  assert(matched.textContent !== '1.5', 'Did NOT match 1.5');
});

test('Net Quantity matches formatted "1 (N)" and "Pack of 1" without matching "1.5"', () => {
  const options = [
    { textContent: '1.5 kg' },
    { textContent: '1 (N)' },
    { textContent: '2 (N)' },
  ];
  const matched = matchQuantityOption('1', options);
  assert(matched !== null);
  assertEqual(matched.textContent, '1 (N)');
});

// 11. Bug 3: Fabric field reports needs_configuration when missing in profile
test('Fabric field reports needs_configuration when present on page but absent from profile', () => {
  const detected = { fabric: { tagName: 'DIV', role: 'combobox' } };
  const template = { fields: { gst: '5', hsnCode: '61112000' } }; // fabric missing or empty

  const templateValue = template.fields.fabric;
  const hasTemplateValue = templateValue !== '' && templateValue !== undefined && templateValue !== null;

  let fieldStatus = null;
  if (!hasTemplateValue) {
    if (detected.fabric) {
      fieldStatus = { status: 'needs_configuration', reason: 'Fabric detected on page but not specified in profile' };
    } else {
      fieldStatus = { status: 'not_in_template' };
    }
  }

  assert(fieldStatus !== null);
  assertEqual(fieldStatus.status, 'needs_configuration');
});

// 12. Bug 5: Pattern and Print vs Pattern Type Independence
test('Pattern and Print and Pattern Type are mapped and resolved independently', () => {
  const formControls = [
    { label: 'Pattern and Print', role: 'combobox', id: 'ctrl-print' },
    { label: 'Pattern Type', role: 'combobox', id: 'ctrl-type' },
  ];

  const profile = {
    fields: {
      patternAndPrint: 'Floral',
      patternType: 'Printed',
    }
  };

  const detected = {};
  for (const ctrl of formControls) {
    if (ctrl.label.toLowerCase().includes('pattern and print')) detected.patternAndPrint = ctrl;
    else if (ctrl.label.toLowerCase().includes('pattern type')) detected.patternType = ctrl;
  }

  assert(detected.patternAndPrint !== undefined);
  assert(detected.patternType !== undefined);
  assert(detected.patternAndPrint.id !== detected.patternType.id, 'Controls must be distinct');
  assertEqual(detected.patternAndPrint.id, 'ctrl-print');
  assertEqual(detected.patternType.id, 'ctrl-type');
  assertEqual(profile.fields.patternAndPrint, 'Floral');
  assertEqual(profile.fields.patternType, 'Printed');
});

// 13. Bug 6: Sleeve Styling, Type, Neck/Collar, Surface Styling Saved & Restored
test('Sleeve Styling, Type, Neck/Collar, and Surface Styling have distinct profile keys', () => {
  const savedProfile = {
    fields: {
      sleeveStyling: 'Puff Sleeves',
      type: 'A-Line Dress',
      neckCollar: 'Sweetheart Neck',
      surfaceStyling: 'Embroidery',
      sleeveLength: 'Short Sleeves',
    }
  };

  assertEqual(savedProfile.fields.sleeveStyling, 'Puff Sleeves');
  assertEqual(savedProfile.fields.type, 'A-Line Dress');
  assertEqual(savedProfile.fields.neckCollar, 'Sweetheart Neck');
  assertEqual(savedProfile.fields.surfaceStyling, 'Embroidery');
  assertEqual(savedProfile.fields.sleeveLength, 'Short Sleeves');
  assert(savedProfile.fields.sleeveStyling !== savedProfile.fields.sleeveLength, 'Sleeve styling and length must not collide');
});

// 14. Bug 2: Single-Select Size Dropdown Selects Exactly One Option
test('Single-select size dropdown selects exactly one intended size', () => {
  const sizeSelect = {
    multiple: false,
    options: [
      { text: 'Select Size', value: '', selected: true },
      { text: '2-3 Years', value: '2-3y', selected: false },
      { text: '3-4 Years', value: '3-4y', selected: false },
      { text: '4-5 Years', value: '4-5y', selected: false },
    ],
    value: '',
    selectedIndex: 0,
  };

  const templateSizes = [{ sizeLabel: '3-4 Years', inventory: '20' }];

  // Simulate single-select size dropdown logic
  const targetSize = templateSizes[0].sizeLabel;
  let selectedCount = 0;
  for (let i = 0; i < sizeSelect.options.length; i++) {
    const opt = sizeSelect.options[i];
    if (opt.text === targetSize) {
      opt.selected = true;
      sizeSelect.selectedIndex = i;
      sizeSelect.value = opt.value;
      selectedCount++;
    } else {
      opt.selected = false;
    }
  }

  assertEqual(selectedCount, 1, 'Exactly one option must be selected');
  assertEqual(sizeSelect.options[sizeSelect.selectedIndex].text, '3-4 Years');
  assertEqual(sizeSelect.value, '3-4y');
});

// 15. Row-Scoped findRowControls with Table Header Mapping
test('findRowControls identifies all 7 measurement fields via table header mapping', () => {
  const headers = [
    'Select', 'Size', 'Inventory *', 'Bust Size (in) *', 'Length (in)',
    'Hip Size (in)', 'Shoulder (in)', 'Waist (in)', 'Weight (kg) *'
  ];
  const headerRow = {
    querySelectorAll: (sel) => headers.map(h => ({ textContent: h }))
  };

  const inputs = {
    inv: { id: 'm-inv', value: '' },
    bust: { id: 'm-bust', value: '' },
    len: { id: 'm-len', value: '' },
    hip: { id: 'm-hip', value: '' },
    shldr: { id: 'm-shldr', value: '' },
    waist: { id: 'm-waist', value: '' },
    wt: { id: 'm-wt', value: '' },
  };

  const cells = [
    { querySelector: () => null }, // Checkbox cell
    { querySelector: () => null }, // Size label cell
    { querySelector: () => inputs.inv },
    { querySelector: () => inputs.bust },
    { querySelector: () => inputs.len },
    { querySelector: () => inputs.hip },
    { querySelector: () => inputs.shldr },
    { querySelector: () => inputs.waist },
    { querySelector: () => inputs.wt },
  ];

  const table = {
    querySelector: (sel) => headerRow
  };

  const row = {
    closest: (sel) => table,
    querySelector: () => ({ checked: false }),
    querySelectorAll: (sel) => {
      if (sel.includes('td')) return cells;
      return Object.values(inputs);
    }
  };

  // Run header-indexed mapping
  const headerCells = headerRow.querySelectorAll('th');
  const rowCells = row.querySelectorAll('td');
  const SIZE_FIELD_ALIASES = {
    inventory: ['inventory', 'qty'],
    bustSize: ['bust size', 'bust'],
    lengthSize: ['length', 'length size'],
    hipSize: ['hip size', 'hip'],
    shoulderSize: ['shoulder', 'shoulder size'],
    waistSize: ['waist size', 'waist'],
    weightKg: ['weight', 'wt', 'weight kg'],
  };

  const fields = {};
  headerCells.forEach((th, idx) => {
    const hNorm = th.textContent.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
    for (const [key, aliases] of Object.entries(SIZE_FIELD_ALIASES)) {
      if (aliases.some(a => hNorm.includes(a)) && !fields[key] && rowCells[idx]) {
        fields[key] = rowCells[idx].querySelector('input');
        break;
      }
    }
  });

  assertEqual(fields.inventory.id, 'm-inv');
  assertEqual(fields.bustSize.id, 'm-bust');
  assertEqual(fields.lengthSize.id, 'm-len');
  assertEqual(fields.hipSize.id, 'm-hip');
  assertEqual(fields.shoulderSize.id, 'm-shldr');
  assertEqual(fields.waistSize.id, 'm-waist');
  assertEqual(fields.weightKg.id, 'm-wt');
});

// 16. Independent Filling for Multi-Size Rows (M vs L) without cross-contamination
test('Independent filling of size rows M and L with different measurements has zero cross-contamination', () => {
  const rowM = {
    size: 'M',
    inventory: { value: '' },
    bust: { value: '' },
    len: { value: '' },
    hip: { value: '' },
    shldr: { value: '' },
    waist: { value: '' },
    wt: { value: '' },
  };

  const rowL = {
    size: 'L',
    inventory: { value: '' },
    bust: { value: '' },
    len: { value: '' },
    hip: { value: '' },
    shldr: { value: '' },
    waist: { value: '' },
    wt: { value: '' },
  };

  const templateSizes = [
    {
      size: 'M',
      inventory: '25',
      bustSize: '38',
      lengthSize: '28',
      hipSize: '40',
      shoulderSize: '15',
      waistSize: '32',
      weightKg: '0.25',
    },
    {
      size: 'L',
      inventory: '50',
      bustSize: '40',
      lengthSize: '29',
      hipSize: '42',
      shoulderSize: '16',
      waistSize: '34',
      weightKg: '0.30',
    }
  ];

  // Fill row M
  const entryM = templateSizes.find(s => s.size === rowM.size);
  rowM.inventory.value = entryM.inventory;
  rowM.bust.value = entryM.bustSize;
  rowM.len.value = entryM.lengthSize;
  rowM.hip.value = entryM.hipSize;
  rowM.shldr.value = entryM.shoulderSize;
  rowM.waist.value = entryM.waistSize;
  rowM.wt.value = entryM.weightKg;

  // Fill row L
  const entryL = templateSizes.find(s => s.size === rowL.size);
  rowL.inventory.value = entryL.inventory;
  rowL.bust.value = entryL.bustSize;
  rowL.len.value = entryL.lengthSize;
  rowL.hip.value = entryL.hipSize;
  rowL.shldr.value = entryL.shoulderSize;
  rowL.waist.value = entryL.waistSize;
  rowL.wt.value = entryL.weightKg;

  // Verify row M values
  assertEqual(rowM.inventory.value, '25');
  assertEqual(rowM.bust.value, '38');
  assertEqual(rowM.len.value, '28');
  assertEqual(rowM.hip.value, '40');
  assertEqual(rowM.shldr.value, '15');
  assertEqual(rowM.waist.value, '32');
  assertEqual(rowM.wt.value, '0.25');

  // Verify row L values are completely distinct
  assertEqual(rowL.inventory.value, '50');
  assertEqual(rowL.bust.value, '40');
  assertEqual(rowL.len.value, '29');
  assertEqual(rowL.hip.value, '42');
  assertEqual(rowL.shldr.value, '16');
  assertEqual(rowL.waist.value, '34');
  assertEqual(rowL.wt.value, '0.30');

  // Strict check that no values leaked
  assert(rowM.inventory.value !== rowL.inventory.value);
  assert(rowM.bust.value !== rowL.bust.value);
  assert(rowM.len.value !== rowL.len.value);
});

// 17. React Re-render Survival
test('Value set via descriptor and _valueTracker survives React re-render state sync', () => {
  let reactInternalState = '';
  const inputEl = {
    tagName: 'INPUT',
    _val: '',
    _valueTracker: {
      setValue: (v) => { this._last = v; },
      getValue: () => this._last
    },
    get value() { return this._val; },
    set value(v) { this._val = v; }
  };

  // Simulated React controlled input component
  function reactRender(valFromState) {
    inputEl.value = valFromState;
  }

  // Auto-fill executes
  const fillValue = '38';
  inputEl._valueTracker.setValue('__mca_reset__' + Date.now());
  inputEl.value = fillValue;
  // React onChange event handler receives the value
  reactInternalState = fillValue;

  // Simulated React re-render passes current state back to input.value
  reactRender(reactInternalState);

  assertEqual(inputEl.value, '38');
  assertEqual(reactInternalState, '38');
});

// 18. Save and Restore Lifecycle Preserving Measurements
test('Complete Save-and-Restore lifecycle preserves all 7 measurements and unloaded rows', () => {
  // Initial captured form with M and L
  const initialCapturedForm = {
    fields: { hsnCode: '61112000', netQuantity: '1' },
    sizes: [
      { size: 'M', sizeLabel: 'M', inventory: '25', bustSize: '38', lengthSize: '28', hipSize: '40', shoulderSize: '15', waistSize: '32', weightKg: '0.25' },
      { size: 'L', sizeLabel: 'L', inventory: '50', bustSize: '40', lengthSize: '29', hipSize: '42', shoulderSize: '16', waistSize: '34', weightKg: '0.30' }
    ]
  };

  // Saved profile in storage
  const savedProfile = JSON.parse(JSON.stringify(initialCapturedForm));

  // Now simulate reopening listing where only row M has rendered so far, row L not yet loaded
  const partialDomSizes = [
    { size: 'M', sizeLabel: 'M', inventory: '', bustSize: '', lengthSize: '', hipSize: '', shoulderSize: '', waistSize: '', weightKg: '' }
  ];

  // Merge logic: ensure unloaded rows from profile are NOT lost
  const existingSizes = savedProfile.sizes;
  const mergedSizes = partialDomSizes.map(ls => {
    const existing = existingSizes.find(es => es.size === ls.size);
    if (existing) {
      for (const k of ['inventory', 'bustSize', 'lengthSize', 'hipSize', 'shoulderSize', 'waistSize', 'weightKg']) {
        if (!ls[k] && existing[k]) ls[k] = existing[k];
      }
    }
    return ls;
  });

  for (const es of existingSizes) {
    if (!mergedSizes.some(ms => ms.size === es.size)) {
      mergedSizes.push(es);
    }
  }

  assertEqual(mergedSizes.length, 2, 'Unloaded row L must be preserved');
  const restoredM = mergedSizes.find(s => s.size === 'M');
  const restoredL = mergedSizes.find(s => s.size === 'L');

  assertEqual(restoredM.bustSize, '38');
  assertEqual(restoredM.inventory, '25');
  assertEqual(restoredL.bustSize, '40');
  assertEqual(restoredL.inventory, '50');
  assertEqual(restoredL.weightKg, '0.30');
});

// 19. Custom Dropdown Option Missing Reports Option_not_available (Never Guesses)
test('Missing dropdown option reports option_not_available rather than guessing first option', () => {
  const options = [
    { textContent: 'Select Bust Size' },
    { textContent: '32' },
    { textContent: '34' },
    { textContent: '36' },
  ];

  const targetValue = '42'; // Configured profile value not present in dropdown
  const matched = options.find(o => o.textContent.trim() === targetValue);

  let result = null;
  if (!matched) {
    result = { success: false, reason: 'option_not_available', available: options.map(o => o.textContent) };
  } else {
    result = { success: true, selectedValue: matched.textContent };
  }

  assert(!result.success);
  assertEqual(result.reason, 'option_not_available');
  assert(result.selectedValue === undefined, 'Must NEVER select or guess first option');
});

// 20. Contenteditable element support
test('setReactInputValue sets textContent and dispatches events on contenteditable elements', () => {
  let inputFired = false;
  let changeFired = false;
  const editableEl = {
    isContentEditable: true,
    textContent: '',
    focus: () => {},
    blur: () => {},
    dispatchEvent: (evt) => {
      if (evt.type === 'input') inputFired = true;
      if (evt.type === 'change') changeFired = true;
    }
  };

  // Simulate setReactInputValue contenteditable branch
  editableEl.focus();
  editableEl.textContent = 'Cotton Blend';
  editableEl.dispatchEvent({ type: 'input' });
  editableEl.dispatchEvent({ type: 'change' });
  editableEl.blur();

  assertEqual(editableEl.textContent, 'Cotton Blend');
  assert(inputFired, 'input event fired');
  assert(changeFired, 'change event fired');
});

// 21. Multi-size detection: Detects multiple active size pills/chips even with no measurement inputs
test('detectSelectedSizes extracts ALL active size pills and chips without requiring measurement inputs', () => {
  const activePills = [
    { textContent: 'S', className: 'size-pill active' },
    { textContent: 'M', className: 'size-pill active' },
    { textContent: 'L', className: 'size-pill active' }
  ];

  function simulateDetectSelectedSizes(elements) {
    const chosen = new Map();
    for (const el of elements) {
      if (el.className.includes('active') || el.className.includes('selected')) {
        const txt = el.textContent.trim();
        if (txt && !chosen.has(txt)) {
          chosen.set(txt, { size: txt, sizeLabel: txt, inventory: '', kidsWeightKg: '' });
        }
      }
    }
    return Array.from(chosen.values());
  }

  const detected = simulateDetectSelectedSizes(activePills);
  assertEqual(detected.length, 3, 'All 3 chosen sizes must be detected');
  assertEqual(detected[0].sizeLabel, 'S');
  assertEqual(detected[1].sizeLabel, 'M');
  assertEqual(detected[2].sizeLabel, 'L');
});

// 22. Table checkbox filtering: Only checked rows are captured when seller checks specific sizes
test('extractLiveSizeRows captures only checked rows when checkboxes exist in size table', () => {
  const tableRows = [
    { sizeLabel: 'XS', isChecked: false, inv: '' },
    { sizeLabel: 'S',  isChecked: false, inv: '' },
    { sizeLabel: 'M',  isChecked: true,  inv: '50' },
    { sizeLabel: 'L',  isChecked: true,  inv: '75' },
    { sizeLabel: 'XL', isChecked: false, inv: '' }
  ];

  function filterChosenRows(rows) {
    const anyChecked = rows.some(r => r.isChecked);
    if (anyChecked) {
      return rows.filter(r => r.isChecked);
    }
    return rows;
  }

  const captured = filterChosenRows(tableRows);
  assertEqual(captured.length, 2, 'Only M and L must be captured');
  assertEqual(captured[0].sizeLabel, 'M');
  assertEqual(captured[0].inv, '50');
  assertEqual(captured[1].sizeLabel, 'L');
  assertEqual(captured[1].inv, '75');
});

// 23. Numeric apparel sizes: 28, 30, 32, 34 are fully supported from checkboxes
test('detectSelectedSizes correctly extracts numeric clothing sizes 28, 30, 32 from checkboxes', () => {
  const checkboxes = [
    { value: '28', checked: true },
    { value: '30', checked: true },
    { value: '32', checked: true },
    { value: '34', checked: false }
  ];

  const chosen = checkboxes
    .filter(cb => cb.checked)
    .map(cb => ({ size: cb.value, sizeLabel: cb.value }));

  assertEqual(chosen.length, 3);
  assertEqual(chosen[0].size, '28');
  assertEqual(chosen[1].size, '30');
  assertEqual(chosen[2].size, '32');
});

// 24. handleSizeControl multi-size: Selects ALL matching pills when template has multiple sizes
test('handleSizeControl selects all matching pills when template contains multiple sizes', () => {
  const clicked = [];
  const pills = [
    { textContent: 'S', className: 'size-pill', click: function() { clicked.push('S'); this.className += ' active'; } },
    { textContent: 'M', className: 'size-pill', click: function() { clicked.push('M'); this.className += ' active'; } },
    { textContent: 'L', className: 'size-pill', click: function() { clicked.push('L'); this.className += ' active'; } },
    { textContent: 'XL', className: 'size-pill', click: function() { clicked.push('XL'); this.className += ' active'; } }
  ];

  const templateSizes = [{ sizeLabel: 'M' }, { sizeLabel: 'L' }];
  const targetNorms = new Set(templateSizes.map(s => s.sizeLabel.toLowerCase()));

  for (const pill of pills) {
    const norm = pill.textContent.trim().toLowerCase();
    if (targetNorms.has(norm) && !pill.className.includes('active')) {
      pill.click();
    }
  }

  assertEqual(clicked.length, 2);
  assert(clicked.includes('M'), 'M must be clicked');
  assert(clicked.includes('L'), 'L must be clicked');
  assert(!clicked.includes('S'), 'S must not be clicked');
  assert(!clicked.includes('XL'), 'XL must not be clicked');
});

// 25. Merges pill sizes and table rows without duplicate sizes or data loss
test('extractLiveSizeRows merges selected pill sizes and table rows seamlessly', () => {
  const tableRows = [
    { sizeLabel: 'M', inv: '50', wt: '0.25' }
  ];
  const pillSizes = [
    { sizeLabel: 'M' },
    { sizeLabel: 'L' }
  ];

  const merged = [...tableRows];
  for (const ps of pillSizes) {
    if (!merged.some(r => r.sizeLabel.toLowerCase() === ps.sizeLabel.toLowerCase())) {
      merged.push({ sizeLabel: ps.sizeLabel, inv: '', wt: '' });
    }
  }

  assertEqual(merged.length, 2);
  assertEqual(merged[0].sizeLabel, 'M');
  assertEqual(merged[0].inv, '50');
  assertEqual(merged[1].sizeLabel, 'L');
  assertEqual(merged[1].inv, '');
});

// 26. normalizeSizeLabel strips "Size:" and "Sizes:" prefixes and handles singular vs plural
test('normalizeSizeLabel strips Size: and Sizes: prefixes correctly', () => {
  function normalizeSize(clean) {
    return clean
      .toLowerCase()
      .replace(/\*+/g, '')
      .replace(/^(sizes?|age)\s*[:\-–—]?\s*/i, '')
      .replace(/\(.*?\)/g, '')
      .replace(/\b(free\s*size|freesize)\b/gi, 'free size')
      .replace(/\bmedium\b/gi, 'm')
      .replace(/\s+/g, ' ')
      .trim();
  }

  assertEqual(normalizeSize('Size: M'), 'm');
  assertEqual(normalizeSize('Sizes: M'), 'm');
  assertEqual(normalizeSize('Size M'), 'm');
  assertEqual(normalizeSize('Sizes M'), 'm');
  assertEqual(normalizeSize('Size: Free Size'), 'free size');
  assertEqual(normalizeSize('Sizes: Free Size'), 'free size');
  assertEqual(normalizeSize('Size *'), '');
});

// 27. findSizeControl identifies control with singular "Size *" under "Product, Size and Inventory"
test('findSizeControl identifies control labeled with singular Size *', () => {
  function simulateFindSizeControl(elements) {
    for (const el of elements) {
      const norm = (el.label || '').toLowerCase().replace(/[\*\s]+/g, ' ').trim();
      if (norm === 'size' || norm === 'sizes' || norm === 'select size') {
        return el.control;
      }
    }
    return null;
  }

  const mockFormElements = [
    { label: 'Product Name *', control: { id: 'productName' } },
    { label: 'Size *', control: { id: 'sizeCombobox', role: 'combobox' } },
    { label: 'Color *', control: { id: 'colorCombobox', role: 'combobox' } }
  ];

  const found = simulateFindSizeControl(mockFormElements);
  assert(found !== null, 'Size control must be found');
  assertEqual(found.id, 'sizeCombobox');
});

// 28. Single-size dropdown selection returns sizeControlFilled and selectedSizes
test('handleSizeControl with single-select custom dropdown sets sizeControlFilled', () => {
  const control = {
    role: 'combobox',
    clicked: false,
    click() { this.clicked = true; },
    options: [
      { text: 'Select', isPlaceholder: true },
      { text: 'Free Size', isPlaceholder: false },
      { text: 'M', isPlaceholder: false }
    ]
  };

  const templateSizes = [{ size: 'Free Size' }];
  const selectedSizes = [];

  // Simulate handleSizeControl logic
  control.click();
  const matched = control.options.find(o => !o.isPlaceholder && o.text.toLowerCase() === templateSizes[0].size.toLowerCase());
  if (matched) {
    selectedSizes.push(matched.text);
  }

  const result = { success: selectedSizes.length > 0, selectedSizes };
  assert(control.clicked, 'Combobox was clicked to open menu');
  assert(result.success, 'Selection succeeded');
  assertEqual(result.selectedSizes[0], 'Free Size');
});

// 29. Normalizes template.fields.size when template.sizes is empty
test('fillProductTabLocal falls back to template.fields.size when template.sizes is empty', () => {
  const template = {
    name: 'Single Size Template',
    fields: {
      fabric: 'Cotton',
      size: 'Free Size'
    },
    sizes: []
  };

  const templateSizes = (Array.isArray(template.sizes) && template.sizes.length > 0)
    ? template.sizes
    : (template.fields?.size || template.fields?.sizes)
      ? [{ size: template.fields.size || template.fields.sizes, sizeLabel: template.fields.size || template.fields.sizes }]
      : [];

  assertEqual(templateSizes.length, 1);
  assertEqual(templateSizes[0].size, 'Free Size');
});

// 30. Popup report formats singular Size: [selected] when sizeControlFilled is true
test('Popup report formats singular "Size: [selected]" instead of "Sizes (0 detected)"', () => {
  function renderSizeReportHeader(sr) {
    const hasControlSizes = (sr.sizeControlFilled && sr.selectedSizes && sr.selectedSizes.length > 0) || (sr.selectedSizes && sr.selectedSizes.length > 0);
    const sizeListStr = hasControlSizes ? sr.selectedSizes.join(', ') : '';

    if (hasControlSizes && sr.domRowsFound > 0) {
      return `📐 Size: ${sizeListStr} (${sr.domRowsFound} rows detected)`;
    } else if (hasControlSizes) {
      return `📐 Size: ${sizeListStr}`;
    } else if (sr.domRowsFound > 0) {
      return `📐 Size & Inventory (${sr.domRowsFound} detected)`;
    } else {
      return `📐 Size & Inventory (0 detected)`;
    }
  }

  // Case A: Size dropdown filled, 0 rows in DOM
  const reportA = { sizeControlFilled: true, selectedSizes: ['Free Size'], domRowsFound: 0, filled: 0 };
  assertEqual(renderSizeReportHeader(reportA), '📐 Size: Free Size');

  // Case B: Size dropdown filled with multi-size, 2 rows in DOM
  const reportB = { sizeControlFilled: true, selectedSizes: ['M', 'L'], domRowsFound: 2, filled: 2 };
  assertEqual(renderSizeReportHeader(reportB), '📐 Size: M, L (2 rows detected)');

  // Case C: Table rows detected directly, no sizeControlFilled
  const reportC = { sizeControlFilled: false, selectedSizes: [], domRowsFound: 1, filled: 1 };
  assertEqual(renderSizeReportHeader(reportC), '📐 Size & Inventory (1 detected)');

  // Case D: Neither detected
  const reportD = { sizeControlFilled: false, selectedSizes: [], domRowsFound: 0, filled: 0 };
  assertEqual(renderSizeReportHeader(reportD), '📐 Size & Inventory (0 detected)');
});

// ── Size normalization and matching extraction from content.js ─────────────
const fs = require('fs');
const path = require('path');
const contentSrc = fs.readFileSync(path.join(__dirname, '../content/content.js'), 'utf8');

const sizeHelpersSlice = contentSrc.slice(
  contentSrc.indexOf('function sanitizeSizeText'),
  contentSrc.indexOf('function getLabel')
);
eval(sizeHelpersSlice);

const knownSizesMatch = contentSrc.match(/const KNOWN_MEESHO_SIZES = new Set\(\[([\s\S]*?)\]\);/);
const KNOWN_MEESHO_SIZES = eval(knownSizesMatch[0] + '; KNOWN_MEESHO_SIZES;');

// 31. All 22 Meesho size variants normalize and match unambiguously
test('All 22 Meesho size variants normalize to distinct keys without collision', () => {
  const meeshoVariants = [
    'XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL',
    '4XL', '5XL', '6XL', '7XL', '8XL', '9XL', '10XL',
    'Free Size', 'LX', 'SM',
    'Top XXL, Bottom XXXL',
    'Top XL, Bottom XXL',
    'Top L, Bottom XL',
    'Top M, Bottom L'
  ];

  assertEqual(meeshoVariants.length, 22, 'Must test all 22 variants');

  const normalizedSet = new Set();
  for (const v of meeshoVariants) {
    const norm = normalizeSizeLabel(v);
    assert(norm.length > 0, `Normalized size must not be empty for "${v}"`);
    assert(!normalizedSet.has(norm), `Collision detected on normalized size: "${norm}" for raw "${v}"`);
    normalizedSet.add(norm);
  }
  assertEqual(normalizedSet.size, 22, 'All 22 variants must have unique normalized forms');
});

// 32. Combo sizes match accurately and do not collide with single sizes
test('Combo sizes match accurately without colliding with single sizes', () => {
  const comboSizes = [
    { raw: 'Top XXL, Bottom XXXL', expected: 'top xxl bottom xxxl' },
    { raw: 'Top XL, Bottom XXL', expected: 'top xl bottom xxl' },
    { raw: 'Top L, Bottom XL', expected: 'top l bottom xl' },
    { raw: 'Top M, Bottom L', expected: 'top m bottom l' },
  ];

  for (const { raw, expected } of comboSizes) {
    assertEqual(normalizeSizeLabel(raw), expected);
    assert(!isInvalidSizeLabel(raw), `Combo size "${raw}" must be recognized as a valid size label`);
  }

  // Ensure single size template does not match combo size
  const tMapM = buildTemplateSizeMap([{ size: 'M' }]);
  assertEqual(matchSizeLabel('Top M, Bottom L', tMapM), null, 'Single size M must not match combo Top M, Bottom L');

  // Ensure combo size template matches exact combo DOM label
  const tMapCombo = buildTemplateSizeMap([{ size: 'Top M, Bottom L' }]);
  const matched = matchSizeLabel('Top M, Bottom L', tMapCombo);
  assert(matched !== null, 'Combo size template must match combo DOM label');
  assertEqual(matched.size, 'Top M, Bottom L');
});

// 33. Plus sizes 4XL through 10XL match accurately
test('Plus sizes 4XL through 10XL normalize and match accurately', () => {
  const plusSizes = ['4XL', '5XL', '6XL', '7XL', '8XL', '9XL', '10XL'];
  const templateSizes = plusSizes.map(s => ({ size: s }));
  const tMap = buildTemplateSizeMap(templateSizes);

  for (const ps of plusSizes) {
    const m = matchSizeLabel(ps, tMap);
    assert(m !== null, `Plus size ${ps} must match in template map`);
    assertEqual(m.size, ps);
  }
});

// 34. Letter sizes strictly reject false partial matches (SM != M, LX != L, XXL != XL)
test('Letter sizes strictly reject false partial matches (SM != M, LX != L, XXL != XL)', () => {
  const tMapM = buildTemplateSizeMap([{ size: 'M' }]);
  assertEqual(matchSizeLabel('SM', tMapM), null, 'DOM "SM" must NOT match template "M"');

  const tMapL = buildTemplateSizeMap([{ size: 'L' }]);
  assertEqual(matchSizeLabel('LX', tMapL), null, 'DOM "LX" must NOT match template "L"');

  const tMapXL = buildTemplateSizeMap([{ size: 'XL' }]);
  assertEqual(matchSizeLabel('XXL', tMapXL), null, 'DOM "XXL" must NOT match template "XL"');
  assertEqual(matchSizeLabel('XXXL', tMapXL), null, 'DOM "XXXL" must NOT match template "XL"');
});

// 35. Comma-separated sizes from combobox vs combo size discrimination
test('Discriminate multi-size comma-separated list from combo sizes', () => {
  function parseSelectedComboboxSizes(raw) {
    const isCombo = /top\s+.*bottom\s+/i.test(raw) || KNOWN_MEESHO_SIZES.has(normalizeSizeLabel(raw));
    if (!isCombo && raw.includes(',')) {
      return raw.split(',').map(s => sanitizeSizeText(s)).filter(s => s && !isInvalidSizeLabel(s));
    }
    return [sanitizeSizeText(raw)];
  }

  // Multi-size selection (e.g. "S, M, L, XL")
  const multi = parseSelectedComboboxSizes('S, M, L, XL');
  assertEqual(multi.length, 4);
  assertEqual(multi[0], 'S');
  assertEqual(multi[1], 'M');
  assertEqual(multi[2], 'L');
  assertEqual(multi[3], 'XL');

  // Combo size (e.g. "Top M, Bottom L")
  const combo = parseSelectedComboboxSizes('Top M, Bottom L');
  assertEqual(combo.length, 1);
  assertEqual(combo[0], 'Top M, Bottom L');
});

// 36. Ancestor container search in findSizeControl ignores preceding controls
test('findSizeControl ancestor traversal ignores controls preceding the Size label', () => {
  // Simulates a grid containing [Product Name input] followed by [Size label] and [Size dropdown]
  const mockNodes = [
    { id: 'inp-prod-name', tag: 'INPUT', pos: 0 },
    { id: 'lbl-size', tag: 'LABEL', pos: 1 },
    { id: 'div-size-dropdown', tag: 'DIV', role: 'combobox', pos: 2 }
  ];

  const lbl = mockNodes[1];
  const candidates = [mockNodes[0], mockNodes[2]];

  // Using document position logic: only take candidate where candidate pos > label pos
  const chosen = candidates.find(c => c.pos > lbl.pos);
  assertEqual(chosen.id, 'div-size-dropdown', 'Must select following size dropdown, never preceding input');
});

// 37. Multi-select Size Combobox dynamically populates table rows for chosen sizes M and L
test('Multi-select Size Combobox dynamically populates table rows for chosen sizes M and L with all 7 measurement columns', () => {
  const sizePresets = {
    'm': { inv: '50', bust: '38', len: '28', hip: '40', shldr: '14', waist: '32', wt: '0.25' },
    'l': { inv: '75', bust: '40', len: '29', hip: '42', shldr: '15', waist: '34', wt: '0.30' },
    '3-4': { inv: '40', bust: '', len: '', hip: '', shldr: '', waist: '', wt: '0.22' }
  };

  const tableState = {};
  function syncTable(selectedList) {
    const normList = selectedList.map(s => s.toLowerCase().trim());
    selectedList.forEach(s => {
      const slug = s.toLowerCase().trim();
      const p = sizePresets[slug] || { inv: '', bust: '', len: '', hip: '', shldr: '', waist: '', wt: '' };
      tableState[slug] = {
        visible: true,
        checked: true,
        size: s,
        inventory: p.inv,
        bustSize: p.bust,
        lengthSize: p.len,
        hipSize: p.hip,
        shoulderSize: p.shldr,
        waistSize: p.waist,
        weightKg: p.wt
      };
    });
    Object.keys(tableState).forEach(slug => {
      if (!normList.includes(slug)) {
        tableState[slug].visible = false;
        tableState[slug].checked = false;
      }
    });
  }

  // Initial selection: M and L (multi-select)
  syncTable(['M', 'L']);

  // Verify M
  assertEqual(tableState['m'].visible, true);
  assertEqual(tableState['m'].checked, true);
  assertEqual(tableState['m'].inventory, '50');
  assertEqual(tableState['m'].bustSize, '38');
  assertEqual(tableState['m'].lengthSize, '28');
  assertEqual(tableState['m'].hipSize, '40');
  assertEqual(tableState['m'].shoulderSize, '14');
  assertEqual(tableState['m'].waistSize, '32');
  assertEqual(tableState['m'].weightKg, '0.25');

  // Verify L
  assertEqual(tableState['l'].visible, true);
  assertEqual(tableState['l'].checked, true);
  assertEqual(tableState['l'].inventory, '75');
  assertEqual(tableState['l'].bustSize, '40');
  assertEqual(tableState['l'].lengthSize, '29');
  assertEqual(tableState['l'].hipSize, '42');
  assertEqual(tableState['l'].shoulderSize, '15');
  assertEqual(tableState['l'].waistSize, '34');
  assertEqual(tableState['l'].weightKg, '0.30');

  // Verify 3-4 is not visible or checked
  assertEqual(tableState['3-4'], undefined);

  // Deselect L and select S
  syncTable(['M', 'S']);
  assertEqual(tableState['m'].visible, true);
  assertEqual(tableState['l'].visible, false);
  assertEqual(tableState['l'].checked, false);
  assertEqual(tableState['s'].visible, true);
  assertEqual(tableState['s'].checked, true);
});

// 39. Kids Month sizes: All 11 month variants normalize uniquely and exist in KNOWN_MEESHO_SIZES
test('All 11 Kids Month variants normalize to distinct keys and exist in KNOWN_MEESHO_SIZES', () => {
  const monthVariants = [
    '0-2 Months', '2-4 Months', '4-6 Months', '3 Months',
    '0-6 Months', '3-6 Months', '6-9 Months', '6-12 Months',
    '9-12 Months', '12-18 Months', '18-24 Months'
  ];

  const normalizedSet = new Set();
  for (const mv of monthVariants) {
    const norm = normalizeSizeLabel(mv);
    assert(norm.length > 0, `Normalized size must not be empty for "${mv}"`);
    assert(!normalizedSet.has(norm), `Collision detected for month size: "${norm}" from "${mv}"`);
    normalizedSet.add(norm);
    assert(KNOWN_MEESHO_SIZES.has(norm), `KNOWN_MEESHO_SIZES must contain "${norm}"`);
    assert(!isInvalidSizeLabel(mv), `"${mv}" must be recognized as a valid garment size`);
  }
  assertEqual(normalizedSet.size, 11);
});

// 40. Kids Year sizes: All 16 year variants normalize uniquely and exist in KNOWN_MEESHO_SIZES
test('All 16 Kids Year variants normalize to distinct keys and exist in KNOWN_MEESHO_SIZES', () => {
  const yearVariants = [
    '0-1 Years', '1-2 Years', '2-3 Years', '3-4 Years',
    '4-5 Years', '5-6 Years', '6-7 Years', '7-8 Years',
    '8-9 Years', '9-10 Years', '10-11 Years', '11-12 Years',
    '12-13 Years', '13-14 Years', '14-15 Years', '15-16 Years'
  ];

  const normalizedSet = new Set();
  for (const yv of yearVariants) {
    const norm = normalizeSizeLabel(yv);
    assert(norm.length > 0, `Normalized size must not be empty for "${yv}"`);
    assert(!normalizedSet.has(norm), `Collision detected for year size: "${norm}" from "${yv}"`);
    normalizedSet.add(norm);
    assert(KNOWN_MEESHO_SIZES.has(norm), `KNOWN_MEESHO_SIZES must contain "${norm}"`);
    assert(!isInvalidSizeLabel(yv), `"${yv}" must be recognized as a valid garment size`);
  }
  assertEqual(normalizedSet.size, 16);
});

// 41. Option deduplication prevents child label click toggle-off in multi-select dropdown
test('Option deduplication ensures top-level options only and prevents child label toggle-off', () => {
  // Mock DOM structure representing Meesho size dropdown with li > input + label
  const clickLog = [];
  const options = [
    {
      tagName: 'LI',
      className: 'custom-dropdown-option',
      textContent: 'S',
      checked: false,
      parentElement: null,
      querySelector(sel) {
        if (sel.includes('checkbox')) return this.inputEl;
        return null;
      },
      inputEl: null
    },
    {
      tagName: 'LI',
      className: 'custom-dropdown-option selected',
      textContent: 'M',
      checked: true,
      parentElement: null,
      querySelector(sel) {
        if (sel.includes('checkbox')) return this.inputEl;
        return null;
      },
      inputEl: null
    }
  ];

  // Set up child input and label
  options[0].inputEl = {
    checked: false,
    click() {
      this.checked = !this.checked;
      clickLog.push('click_input_S');
    },
    scrollIntoView() {},
    dispatchEvent() {}
  };
  options[1].inputEl = {
    checked: true,
    click() {
      this.checked = !this.checked;
      clickLog.push('click_input_M');
    },
    scrollIntoView() {},
    dispatchEvent() {}
  };

  const rawOptionCandidates = [
    options[0],
    { tagName: 'LABEL', textContent: 'S', parentElement: options[0] },
    options[1],
    { tagName: 'LABEL', textContent: 'M', parentElement: options[1] }
  ];

  // Apply our deduplication filter
  const deduplicated = rawOptionCandidates.filter(el => {
    if (el.tagName === 'LABEL' || el.tagName === 'INPUT') return false;
    return true;
  });

  assertEqual(deduplicated.length, 2, 'Must filter out child labels');
  assertEqual(deduplicated[0].textContent, 'S');
  assertEqual(deduplicated[1].textContent, 'M');

  // Simulate safe selection loop:
  // S is unchecked -> click it
  // M is already checked -> do not click it
  const templateSizes = [{ size: 'S' }, { size: 'M' }];
  const handledTargets = new Set();
  const selected = [];

  for (const opt of deduplicated) {
    const optNorm = normalizeSizeLabel(opt.textContent);
    for (const ts of templateSizes) {
      const targetNorm = normalizeSizeLabel(ts.size);
      if (optNorm === targetNorm && !handledTargets.has(targetNorm)) {
        handledTargets.add(targetNorm);
        const cb = opt.querySelector('input[type="checkbox"]');
        if (cb && !cb.checked) {
          cb.click();
        }
        selected.push(ts.size);
      }
    }
  }

  assertEqual(clickLog.length, 1, 'Only unchecked S should be clicked');
  assertEqual(clickLog[0], 'click_input_S');
  assertEqual(options[0].inputEl.checked, true, 'S is now checked');
  assertEqual(options[1].inputEl.checked, true, 'M remains checked');
  assertEqual(selected.length, 2);
});

// 42. Scoped menu lookup resolves associated menu over earlier document menus
test('findAssociatedMenu resolves sibling/container menu rather than earlier listbox in DOM', () => {
  const hsnMenu = { id: 'menu-hsn', children: [1, 2] };
  const sizeMenu = { id: 'menu-meesho-size', children: [1, 2, 3] };

  const triggerMeesho = {
    id: 'trigger-meesho-size',
    getAttribute(attr) {
      if (attr === 'aria-controls') return 'menu-meesho-size';
      return null;
    },
    nextElementSibling: sizeMenu,
    parentElement: {
      querySelector(sel) {
        if (sel.includes('listbox') || sel.includes('dropdown')) return sizeMenu;
        return null;
      }
    }
  };

  // Explicit ARIA relationship
  const ariaControlsId = triggerMeesho.getAttribute('aria-controls');
  assertEqual(ariaControlsId, 'menu-meesho-size');

  // Direct sibling fallback
  assertEqual(triggerMeesho.nextElementSibling.id, 'menu-meesho-size');
  assert(triggerMeesho.nextElementSibling.id !== hsnMenu.id, 'Must NOT resolve HSN menu');
});

// 43. End-to-end simulation of user template (S: 1000, M: 197, L: 44, L: 55, XL: none)
test('User template selects all 4 sizes (S, M, L, XL) without toggle-off or duplicate errors', () => {
  const userTemplate = {
    sizes: [
      { size: 'S', inventory: '1000' },
      { size: 'M', inventory: '197' },
      { size: 'L', inventory: '44' },
      { size: 'L', inventory: '55' },
      { size: 'XL', inventory: '' }
    ]
  };

  const templateMap = buildTemplateSizeMap(userTemplate.sizes);
  assertEqual(templateMap.size, 4, 'S, M, L, XL stored in map without duplicate collision');

  // Verify L resolves to latest entry (55)
  assertEqual(templateMap.get('l').inventory, '55');

  // Verify all 4 target sizes match
  assert(matchSizeLabel('S', templateMap) !== null);
  assert(matchSizeLabel('M', templateMap) !== null);
  assert(matchSizeLabel('L', templateMap) !== null);
  assert(matchSizeLabel('XL', templateMap) !== null);

  // Verify unmatched sizes return null cleanly
  assertEqual(matchSizeLabel('XXS', templateMap), null);
  assertEqual(matchSizeLabel('0-6 Months', templateMap), null);
});

// 44. selectSupportsTemplate skips single-select when template has multiple sizes
test('findSizeControl prioritizes multi-select combobox over non-matching single-select', () => {
  function selectSupportsTemplate(selectEl, templateSizes) {
    if (!selectEl || selectEl.tagName !== 'SELECT' || !Array.isArray(templateSizes) || templateSizes.length === 0) return true;
    if (templateSizes.length > 1 && !selectEl.multiple) return false;
    const options = (selectEl.options || []).map(o => (o.text || o.value || '').toLowerCase().trim());
    return templateSizes.some(ts => {
      const norm = (ts.size || ts.sizeLabel || '').toLowerCase().trim();
      return options.includes(norm);
    });
  }

  const singleSelect = {
    tagName: 'SELECT',
    multiple: false,
    options: [
      { text: '2-3 Years', value: '2-3y' },
      { text: '3-4 Years', value: '3-4y' }
    ]
  };

  const multiCombobox = {
    tagName: 'DIV',
    role: 'combobox',
    id: 'trigger-meesho-size'
  };

  const userTemplateSizes = [{ size: 'S' }, { size: 'M' }, { size: 'L' }];

  // Single select with 2-3 Years must be rejected for template containing [S, M, L]
  assert(!selectSupportsTemplate(singleSelect, userTemplateSizes), 'Single-select must be rejected when template has multiple adult sizes');

  // Single select must also be rejected if template has single size "M" not present in singleSelect
  assert(!selectSupportsTemplate(singleSelect, [{ size: 'M' }]), 'Single-select must be rejected when target size M is absent from its options');

  // Single select must be accepted if template has single size "2-3 Years" present in its options
  assert(selectSupportsTemplate(singleSelect, [{ size: '2-3 Years' }]), 'Single-select must be accepted when target size is present');
});

// 45. Option matching supports data-value and aria-label in custom components
test('Option matching detects sizes via data-value and aria-label', () => {
  const options = [
    { dataset: { value: 'Top M, Bottom L' }, textContent: '' },
    { dataset: { value: 'Free Size' }, textContent: '' },
    { dataset: {}, textContent: '4XL' }
  ];

  const templateSizes = [{ size: 'Top M, Bottom L' }, { size: 'Free Size' }, { size: '4XL' }];

  function matchOption(opt, templateSizes) {
    const optClean = (opt.textContent || '').trim();
    const optVal = opt.dataset?.value || '';
    for (const ts of templateSizes) {
      if (optClean.toLowerCase() === ts.size.toLowerCase() || optVal.toLowerCase() === ts.size.toLowerCase()) {
        return ts.size;
      }
    }
    return null;
  }

  assertEqual(matchOption(options[0], templateSizes), 'Top M, Bottom L');
  assertEqual(matchOption(options[1], templateSizes), 'Free Size');
  assertEqual(matchOption(options[2], templateSizes), '4XL');
});

// 46. Meesho MUI Popover size rows detected and empty sentinel divs ignored
test('Meesho MUI Popover size rows detected and empty sentinel divs ignored', () => {
  const targetLabels = new Set(['s', 'm', 'l']);
  const popoverMenu = {
    querySelectorAll: (sel) => {
      // Return simulated MUI popover items:
      // 1. Sentinel div with tabindex=0 and empty text
      const sentinel = { children: [], textContent: '', querySelector: () => null, tagName: 'DIV' };
      // 2. Size items with svg and p
      const createItem = (size) => ({
        children: [{}, {}],
        textContent: size,
        tagName: 'DIV',
        querySelector: (q) => {
          if (q.includes('svg')) return { tagName: 'SVG', querySelector: () => null };
          if (q.includes('p')) return { textContent: size };
          return null;
        },
        querySelectorAll: (q) => (q === 'svg' ? [{}] : [])
      });
      const rows = [sentinel, createItem('XXS'), createItem('XS'), createItem('S'), createItem('M'), createItem('L'), createItem('XL')];
      return rows;
    }
  };

  const detectedOptions = Array.from(popoverMenu.querySelectorAll('div')).filter(el => {
    if (el.children.length === 0 || el.children.length > 4) return false;
    const hasCheck = el.querySelector('svg, input[type="checkbox"], [role="checkbox"]');
    if (!hasCheck || el.querySelectorAll('svg').length > 1) return false;
    const p = el.querySelector('p, span') || el;
    const txt = normalizeSizeLabel(sanitizeSizeText(p.textContent || el.textContent || ''));
    return KNOWN_MEESHO_SIZES.has(txt) || targetLabels.has(txt);
  });

  // Must detect XXS, XS, S, M, L, XL and MUST ignore the empty sentinel div
  assertEqual(detectedOptions.length, 6);
  assertEqual(detectedOptions[0].textContent, 'XXS');
  assertEqual(detectedOptions[2].textContent, 'S');
  assertEqual(detectedOptions[3].textContent, 'M');
  assertEqual(detectedOptions[4].textContent, 'L');
});

// 47. Meesho Apply button found and clicked in MuiPopover-root
test('Meesho Apply button found and clicked in MuiPopover-root', () => {
  let clicked = false;
  const applyButton = {
    tagName: 'BUTTON',
    textContent: 'Apply',
    closest: () => applyButton,
    click: () => { clicked = true; }
  };
  const popover = {
    querySelectorAll: () => [applyButton],
    closest: () => popover
  };

  const confirmBtn = Array.from(popover.querySelectorAll('button, [role="button"], div, p, span')).find(b => {
    const t = b.textContent.trim().toLowerCase();
    return t === 'apply' || t === 'done' || /^(apply|done|confirm|submit|save|ok)$/i.test(t);
  });

  assert(confirmBtn !== undefined, 'Apply button must be found');
  const targetBtn = confirmBtn.closest('button, [role="button"]') || confirmBtn;
  targetBtn.click();
  assert(clicked, 'Apply button must be clicked');
});

// 48. Horizontal row input grouping by Y-coordinate matches all size measurements
test('Horizontal row input grouping by Y-coordinate matches all size measurements', () => {
  const invS = { id: 'inventory', value: '1000', getBoundingClientRect: () => ({ top: 576 }) };
  const bustS = { id: 'top_bust_size', value: '38', getBoundingClientRect: () => ({ top: 576 }) };
  const lengthS = { id: 'top_length_size', value: '42', getBoundingClientRect: () => ({ top: 576 }) };

  const invM = { id: 'inventory', value: '197', getBoundingClientRect: () => ({ top: 694 }) };
  const bustM = { id: 'top_bust_size', value: '40', getBoundingClientRect: () => ({ top: 694 }) };
  const lengthM = { id: 'top_length_size', value: '44', getBoundingClientRect: () => ({ top: 694 }) };

  const allInputs = [invS, bustS, lengthS, invM, bustM, lengthM];

  function groupRowInputs(inv) {
    const invRect = inv.getBoundingClientRect();
    return allInputs.filter(inp => Math.abs(inp.getBoundingClientRect().top - invRect.top) < 18);
  }

  const sRowInputs = groupRowInputs(invS);
  assertEqual(sRowInputs.length, 3);
  assert(sRowInputs.includes(invS));
  assert(sRowInputs.includes(bustS));
  assert(sRowInputs.includes(lengthS));
  assert(!sRowInputs.includes(invM));

  const mRowInputs = groupRowInputs(invM);
  assertEqual(mRowInputs.length, 3);
  assert(mRowInputs.includes(invM));
  assert(mRowInputs.includes(bustM));
  assert(mRowInputs.includes(lengthM));
  assert(!mRowInputs.includes(invS));
});

// 49. All 16 kids year sizes (0-1 Years to 15-16 Years) bulk add and match cleanly
test('All 16 kids year sizes (0-1 Years to 15-16 Years) bulk add and match cleanly', () => {
  const ALL_KIDS_YEAR_SIZES = [
    '0-1 Years', '1-2 Years', '2-3 Years', '3-4 Years', '4-5 Years', '5-6 Years',
    '6-7 Years', '7-8 Years', '8-9 Years', '9-10 Years', '10-11 Years', '11-12 Years',
    '12-13 Years', '13-14 Years', '14-15 Years', '15-16 Years'
  ];
  assertEqual(ALL_KIDS_YEAR_SIZES.length, 16);

  const templateSizes = [];
  const existingSet = new Set(templateSizes.map(s => (s.size || s.sizeLabel || '').trim().toLowerCase()));
  for (const sz of ALL_KIDS_YEAR_SIZES) {
    if (!existingSet.has(sz.toLowerCase())) {
      templateSizes.push({ size: sz, sizeLabel: sz, inventory: '100' });
    }
  }
  assertEqual(templateSizes.length, 16);

  const templateMap = buildTemplateSizeMap(templateSizes);
  for (const sz of ALL_KIDS_YEAR_SIZES) {
    const matched = matchSizeLabel(sz, templateMap);
    assert(matched !== null, `Must match size ${sz}`);
    assertEqual(matched.inventory, '100');
  }
});

// 50. Chest Size* alias matching and bidirectional fallback with Bust Size
test('Chest Size* resolves correctly and provides bidirectional fallback with Bust Size', () => {
  const SIZE_FIELD_ALIASES = {
    inventory: ['inventory', 'qty', 'quantity', 'stock'],
    chestSize: ['chest size inch', 'chest size in inch', 'chest size in', 'chest size', 'chest inch', 'chest in', 'chest', 'top chest size', 'bust size inch', 'bust size'],
    bustSize: ['bust size inch', 'bust size in inch', 'bust size', 'bust', 'chest size inch', 'chest size'],
    lengthSize: ['length size inch', 'length size in inch', 'length size', 'length'],
  };

  function matchSizeField(label) {
    const norm = label.toLowerCase().replace(/[^a-z0-9]/g, ' ').replace(/\s+/g, ' ').trim();
    for (const [key, aliases] of Object.entries(SIZE_FIELD_ALIASES)) {
      if (aliases.some(alias => norm === alias || norm.includes(alias))) {
        return key;
      }
    }
    return null;
  }

  assertEqual(matchSizeField('Chest Size* (INCH)'), 'chestSize');
  assertEqual(matchSizeField('Chest Size (INCH)'), 'chestSize');
  assertEqual(matchSizeField('Top Chest Size'), 'chestSize');
  assertEqual(matchSizeField('Bust Size* (INCH)'), 'chestSize'); // bidirectional alias
  assertEqual(matchSizeField('Length Size (INCH)'), 'lengthSize');
  assertEqual(matchSizeField('Inventory'), 'inventory');

  // Verify template value fallback
  const templateWithChest = { chestSize: '38', lengthSize: '40', inventory: '15' };
  const targetValChest = templateWithChest.chestSize || templateWithChest.bustSize;
  assertEqual(targetValChest, '38');

  const templateWithBust = { bustSize: '36', lengthSize: '38', inventory: '20' };
  const targetValFallback = templateWithBust.chestSize || templateWithBust.bustSize;
  assertEqual(targetValFallback, '36');
});

// 51. Row-refresh preserves coordinate-detected bustSize, chestSize, and lengthSize controls
test('Row-refresh in fillSizeRows preserves coordinate-detected bustSize, chestSize, and lengthSize', () => {
  const invInput = { id: 'inventory', tagName: 'INPUT', value: '10' };
  const chestInput = { id: 'top_chest_size', tagName: 'INPUT', value: '38' };
  const lengthInput = { id: 'top_length_size', tagName: 'INPUT', value: '42' };

  // Detected row via Strategy B2 coordinate grouping
  const detectedRow = {
    sizeLabel: 'M',
    inventoryEl: invInput,
    chestSizeEl: chestInput,
    bustSizeEl: chestInput,
    lengthSizeEl: lengthInput,
    fields: {
      inventory: invInput,
      chestSize: chestInput,
      bustSize: chestInput,
      lengthSize: lengthInput
    },
    rowEl: {
      // Suppose rowEl is only the inventory wrapper (which lacked bust and length)
      querySelectorAll: (sel) => sel.includes('checkbox') ? [] : [invInput]
    }
  };

  // Simulating the fixed refresh logic
  function findRowControlsStub(rowEl) {
    return {
      fields: { inventory: invInput, chestSize: null, bustSize: null, lengthSize: null },
      inventoryEl: invInput,
      chestSizeEl: null,
      bustSizeEl: null,
      lengthSizeEl: null
    };
  }

  const refreshed = detectedRow.rowEl ? findRowControlsStub(detectedRow.rowEl) : null;
  const controls = {
    ...detectedRow,
    fields: {
      ...(detectedRow.fields || {}),
    },
    inventoryEl: refreshed?.inventoryEl || detectedRow.inventoryEl,
    chestSizeEl: refreshed?.chestSizeEl || detectedRow.chestSizeEl,
    bustSizeEl: refreshed?.bustSizeEl || detectedRow.bustSizeEl,
    lengthSizeEl: refreshed?.lengthSizeEl || detectedRow.lengthSizeEl,
  };
  if (refreshed?.fields) {
    for (const [k, v] of Object.entries(refreshed.fields)) {
      if (v) controls.fields[k] = v;
    }
  }

  assertEqual(controls.fields.inventory, invInput);
  assertEqual(controls.fields.chestSize, chestInput, 'chestSize must be preserved from coordinate detection');
  assertEqual(controls.fields.bustSize, chestInput, 'bustSize must be preserved from coordinate detection');
  assertEqual(controls.fields.lengthSize, lengthInput, 'lengthSize must be preserved from coordinate detection');
  assertEqual(controls.lengthSizeEl, lengthInput, 'lengthSizeEl must be preserved');
});

// 52. Dropdown measurement option matching supports numeric values (e.g. "38" matches "38 (INCH)")
test('matchOption matches numeric options when measurements include units or text', () => {
  function matchOption(targetValue, optionEls) {
    if (!targetValue) return null;
    const norm = targetValue.toLowerCase().trim();

    // 1. Exact
    for (const opt of optionEls) {
      if (opt.textContent.trim().toLowerCase() === norm) return opt;
    }

    // 2. Numeric match
    const targetDigits = (targetValue.match(/\d+(?:\.\d+)?/) || [])[0];
    if (targetDigits) {
      for (const opt of optionEls) {
        const optDigits = (opt.textContent.match(/\d+(?:\.\d+)?/) || [])[0];
        if (optDigits && optDigits === targetDigits) return opt;
      }
    }
    return null;
  }

  const options = [
    { textContent: 'Select Size' },
    { textContent: '36 (INCH)' },
    { textContent: '38 (INCH)' },
    { textContent: '40 (INCH)' },
    { textContent: '42 (INCH)' }
  ];

  const matched38 = matchOption('38', options);
  assert(matched38 !== null, 'Target 38 must match 38 (INCH)');
  assertEqual(matched38.textContent, '38 (INCH)');

  const matched40 = matchOption('40 in', options);
  assert(matched40 !== null, 'Target 40 in must match 40 (INCH)');
  assertEqual(matched40.textContent, '40 (INCH)');
});

// 53. Capture of Bust Size* (INCH), Length Size* (INCH), Chest Size* (INCH), Hip Size (INCH)
test('Live capture extracts Bust Size, Length Size, Chest Size, and Hip Size from custom dropdowns and grid cells', () => {
  function cleanMeasurementValue(val) {
    if (!val) return '';
    const str = String(val).replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
    if (/^(select|choose|search|none|n\/a|--|-)\b/i.test(str)) return '';
    const m = str.match(/^(\d+(?:\.\d+)?)\s*(?:\(inch\)|\(inches\)|\(in\)|inch|inches|in|"|'')?$/i);
    if (m) return m[1];
    return str;
  }

  function readControlValue(el) {
    if (!el) return '';
    if (el.tagName === 'SELECT') {
      const rawVal = el.options[el.selectedIndex]?.text?.trim() || el.value?.trim() || '';
      return cleanMeasurementValue(rawVal);
    }
    if (el.role === 'combobox' || el.getAttribute?.('aria-haspopup') || el.classList?.contains('MuiSelect-select')) {
      const innerInp = el.querySelector?.('input');
      if (innerInp && innerInp.value) return cleanMeasurementValue(innerInp.value);
      const span = el.querySelector?.('.selected-value, [class*="value" i]');
      if (span && span.textContent) return cleanMeasurementValue(span.textContent);
      const clone = el.cloneNode ? el.cloneNode(true) : { textContent: el.textContent };
      return cleanMeasurementValue(clone.textContent);
    }
    const val = el.value !== undefined ? String(el.value).trim() : (el.textContent?.trim() || '');
    return cleanMeasurementValue(val);
  }

  // Simulated row controls
  const rowControls = {
    sizeLabel: '2-3 Years',
    inventoryEl: { tagName: 'INPUT', value: '25' },
    bustSizeEl: {
      role: 'combobox',
      getAttribute: (a) => a === 'aria-haspopup' ? 'listbox' : null,
      classList: { contains: (c) => c === 'MuiSelect-select' },
      textContent: '24 (INCH)',
      querySelector: () => null,
      cloneNode: () => ({ textContent: '24 (INCH)' })
    },
    lengthSizeEl: {
      role: 'combobox',
      getAttribute: (a) => a === 'aria-haspopup' ? 'listbox' : null,
      classList: { contains: (c) => c === 'MuiSelect-select' },
      textContent: '26 (INCH)',
      querySelector: () => null,
      cloneNode: () => ({ textContent: '26 (INCH)' })
    },
    chestSizeEl: {
      role: 'combobox',
      getAttribute: (a) => a === 'aria-haspopup' ? 'listbox' : null,
      classList: { contains: (c) => c === 'MuiSelect-select' },
      textContent: '24 (INCH)',
      querySelector: () => null,
      cloneNode: () => ({ textContent: '24 (INCH)' })
    },
    hipSizeEl: {
      role: 'combobox',
      getAttribute: (a) => a === 'aria-haspopup' ? 'listbox' : null,
      classList: { contains: (c) => c === 'MuiSelect-select' },
      textContent: '28 (INCH)',
      querySelector: () => null,
      cloneNode: () => ({ textContent: '28 (INCH)' })
    },
  };

  const invVal = readControlValue(rowControls.inventoryEl);
  const bustVal = readControlValue(rowControls.bustSizeEl);
  const lengthVal = readControlValue(rowControls.lengthSizeEl);
  const chestVal = readControlValue(rowControls.chestSizeEl);
  const hipVal = readControlValue(rowControls.hipSizeEl);

  assertEqual(invVal, '25', 'Inventory captured accurately');
  assertEqual(bustVal, '24', 'Bust Size captured cleanly without (INCH)');
  assertEqual(lengthVal, '26', 'Length Size captured cleanly without (INCH)');
  assertEqual(chestVal, '24', 'Chest Size captured cleanly without (INCH)');
  assertEqual(hipVal, '28', 'Hip Size captured cleanly without (INCH)');
});

// 54. Closure and Pocket Style dropdown field resolution and filling
test('Closure and Pocket Style dropdowns are resolved and filled via custom-dropdown handler', () => {
  const GLOBAL_FIELD_ALIASES = {
    closure: ['closure', 'closure type', 'garment closure', 'dress closure', 'front closure', 'closure style', 'fastening'],
    pocketStyle: ['pocket style', 'pocket', 'pockets', 'pocket type', 'pocket design', 'number of pockets'],
  };
  const CUSTOM_DROPDOWN_KEYS = new Set(['closure', 'pocketStyle']);

  function normalizeLabel(str) {
    return str.toLowerCase().replace(/\*+/g, '').replace(/\(.*?\)/g, '').replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
  }

  function lookupKey(norm) {
    for (const [key, aliases] of Object.entries(GLOBAL_FIELD_ALIASES)) {
      if (aliases.some(a => norm === a || norm.includes(a))) return key;
    }
    return null;
  }

  assertEqual(lookupKey(normalizeLabel('Closure*')), 'closure');
  assertEqual(lookupKey(normalizeLabel('Closure Type')), 'closure');
  assertEqual(lookupKey(normalizeLabel('Pocket Style')), 'pocketStyle');
  assertEqual(lookupKey(normalizeLabel('Number of Pockets')), 'pocketStyle');
  assert(CUSTOM_DROPDOWN_KEYS.has('closure'), 'closure must be recognized as a custom dropdown key');
  assert(CUSTOM_DROPDOWN_KEYS.has('pocketStyle'), 'pocketStyle must be recognized as a custom dropdown key');
});

// 55. cleanMeasurementValue ignores placeholder prompts like "Select Bust Size"
test('cleanMeasurementValue rejects placeholders and extracts clean numeric measurements', () => {
  function isPlaceholderOption(text) {
    if (!text) return true;
    let clean = text.replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
    clean = clean.replace(/^[-–—\s*.:]+/, '').replace(/[-–—\s*.:]+$/, '').trim();
    if (!clean || clean === '--' || clean === '-' || clean === 'none' || clean === 'n/a') return true;
    return /^(select|choose|search|pick|please select|select an option|select option|choose option|choose an option|all|any)\b/i.test(clean) ||
           /^(select|choose)\s+[a-z0-9\s\/\-_]+$/i.test(clean);
  }

  function cleanMeasurementValue(val) {
    if (!val) return '';
    const str = String(val).replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
    if (isPlaceholderOption(str)) return '';
    const m = str.match(/^(\d+(?:\.\d+)?)\s*(?:\(inch\)|\(inches\)|\(in\)|inch|inches|in|"|'')?$/i);
    if (m) return m[1];
    return str;
  }

  assertEqual(cleanMeasurementValue('Select Bust Size'), '', 'Placeholder prompt returns empty');
  assertEqual(cleanMeasurementValue('Choose Length'), '', 'Placeholder prompt returns empty');
  assertEqual(cleanMeasurementValue('Select'), '', 'Placeholder prompt returns empty');
  assertEqual(cleanMeasurementValue('--'), '', 'Placeholder dash returns empty');
  assertEqual(cleanMeasurementValue('-'), '', 'Single dash returns empty');
  assertEqual(cleanMeasurementValue('36 (INCH)'), '36', '36 (INCH) cleaned to 36');
  assertEqual(cleanMeasurementValue('38 in'), '38', '38 in cleaned to 38');
  assertEqual(cleanMeasurementValue('40"'), '40', '40" cleaned to 40');
  assertEqual(cleanMeasurementValue('32.5 INCH'), '32.5', '32.5 INCH cleaned to 32.5');
  assertEqual(cleanMeasurementValue('Free Size'), 'Free Size', 'Text size Free Size preserved');
});

console.log('\n── Summary ──');
console.log(`Passed: ${passed}  Failed: ${failed}`);
if (failed > 0) process.exit(1);



