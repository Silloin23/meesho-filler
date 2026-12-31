// tests/new-ui-simulation.test.js
// Tests the actual content/content.js against simulated New Meesho UI (Tab 1 & Tab 2)
// and Legacy Meesho UI to verify dual-mode detection, routing, and zero regressions.

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

let passed = 0;
let failed = 0;
const asyncTests = [];

function test(name, fn) {
  asyncTests.push({ name, fn });
}

class MockEvent {
  constructor(type, init = {}) {
    this.type = type;
    this.bubbles = !!init.bubbles;
    this.cancelable = !!init.cancelable;
    this.key = init.key;
  }
}

class MockElement {
  constructor(tagName, attrs = {}, text = '') {
    this.tagName = tagName.toUpperCase();
    this.attrs = { ...attrs };
    this.children = [];
    this.parentElement = null;
    this._text = text;
    this._value = attrs.value || '';
    this.disabled = !!attrs.disabled;
    this.checked = !!attrs.checked;
    this.listeners = {};
    this.classList = {
      _set: new Set((attrs.class || '').split(/\s+/).filter(Boolean)),
      contains: (c) => this.classList._set.has(c),
      add: (c) => this.classList._set.add(c),
      remove: (c) => this.classList._set.delete(c),
    };
    this.className = attrs.class || '';
    this.id = attrs.id || '';
    this.type = attrs.type || '';
    this.name = attrs.name || '';
    this.readOnly = !!attrs.readOnly;
    this.offsetParent = {};
    this.dataset = {};
  }

  get value() { return this._value; }
  set value(v) { this._value = String(v); }

  get textContent() {
    if (this.children.length === 0) return this._text;
    return this._text + this.children.map(c => c.textContent).join(' ');
  }
  set textContent(v) {
    this._text = String(v);
    this.children = [];
  }

  appendChild(child) {
    child.parentElement = this;
    this.children.push(child);
    return child;
  }

  remove() {
    if (this.parentElement) {
      this.parentElement.children = this.parentElement.children.filter(c => c !== this);
      this.parentElement = null;
    }
  }

  getAttribute(k) {
    if (k === 'class') return this.className;
    if (k === 'id') return this.id;
    return this.attrs[k] !== undefined ? String(this.attrs[k]) : null;
  }
  setAttribute(k, v) { this.attrs[k] = String(v); }

  addEventListener(type, fn) {
    if (!this.listeners[type]) this.listeners[type] = [];
    this.listeners[type].push(fn);
  }
  dispatchEvent(evt) {
    if (evt && !evt.target) evt.target = this;
    (this.listeners[evt.type] || []).forEach(fn => fn(evt));
    return true;
  }
  click() {
    this.dispatchEvent(new MockEvent('click', { bubbles: true }));
  }
  focus() {}
  scrollIntoView() {}
  getBoundingClientRect() { return { width: 120, height: 32, top: 10, left: 10 }; }

  cloneNode(deep) {
    const c = new MockElement(this.tagName, { ...this.attrs }, this._text);
    if (deep) {
      for (const ch of this.children) c.appendChild(ch.cloneNode(true));
    }
    return c;
  }

  matches(sel) {
    return sel.split(',').some(s => matchSimpleSelector(this, s.trim()));
  }

  closest(sel) {
    let curr = this;
    while (curr) {
      if (curr.matches(sel)) return curr;
      curr = curr.parentElement;
    }
    return null;
  }

  contains(other) {
    let curr = other;
    while (curr) {
      if (curr === this) return true;
      curr = curr.parentElement;
    }
    return false;
  }

  querySelectorAll(sel) {
    const results = [];
    const walk = (node) => {
      for (const ch of node.children) {
        if (ch.matches(sel)) results.push(ch);
        walk(ch);
      }
    };
    walk(this);
    return results;
  }

  querySelector(sel) {
    return this.querySelectorAll(sel)[0] || null;
  }
}

function matchSimpleSelector(el, sel) {
  if (!sel || !el || !el.tagName) return false;
  // Handle descendant selector (e.g. '[role="group"] button[aria-haspopup="listbox"]')
  const parts = sel.split(/\s+(?![^\[]*\])/);
  if (parts.length > 1) {
    const last = parts[parts.length - 1];
    if (!matchSimpleSelector(el, last)) return false;
    let curr = el.parentElement;
    for (let i = parts.length - 2; i >= 0; i--) {
      while (curr && !matchSimpleSelector(curr, parts[i])) curr = curr.parentElement;
      if (!curr) return false;
      curr = curr.parentElement;
    }
    return true;
  }

  let rem = sel;
  // Tag name at start
  const tagMatch = rem.match(/^([a-zA-Z0-9]+)/);
  if (tagMatch) {
    if (el.tagName !== tagMatch[1].toUpperCase()) return false;
    rem = rem.slice(tagMatch[0].length);
  }
  // :not(...)
  const notMatches = [...rem.matchAll(/:not\(([^)]+)\)/g)];
  for (const m of notMatches) {
    if (matchSimpleSelector(el, m[1])) return false;
    rem = rem.replace(m[0], '');
  }
  // #id
  const idMatch = rem.match(/#([a-zA-Z0-9_-]+)/);
  if (idMatch) {
    if (el.id !== idMatch[1]) return false;
    rem = rem.replace(idMatch[0], '');
  }
  // .class
  const clsMatches = [...rem.matchAll(/\.([a-zA-Z0-9_-]+)/g)];
  for (const m of clsMatches) {
    if (!el.classList.contains(m[1])) return false;
    rem = rem.replace(m[0], '');
  }
  // [attr...]
  const attrMatches = [...rem.matchAll(/\[([^\]=*"~^$]+)(?:([*^$~|]?=)"([^"]*)"(?:\s+i)?)?\]/g)];
  for (const m of attrMatches) {
    const [, attr, op, val] = m;
    const actual = el.getAttribute(attr);
    if (!op) {
      if (actual === null && !(attr === 'disabled' && el.disabled)) return false;
    } else if (op === '=') {
      if ((actual || '').toLowerCase() !== val.toLowerCase()) return false;
    } else if (op === '*=') {
      if (!(actual || '').toLowerCase().includes(val.toLowerCase())) return false;
    }
  }
  return true;
}

function loadContentScript(setupDomFn) {
  const body = new MockElement('body');
  const document = {
    body,
    documentElement: body,
    nodeType: 9,
    querySelector: (s) => body.querySelector(s),
    querySelectorAll: (s) => body.querySelectorAll(s),
    getElementById: (id) => body.querySelector('#' + id),
    addEventListener: () => {},
    dispatchEvent: () => true,
  };
  setupDomFn(document, body);

  let messageHandler = null;
  const chrome = {
    runtime: {
      id: 'test-ext',
      onMessage: { addListener: (fn) => { messageHandler = fn; } },
    },
    storage: {
      local: { get: (_k, cb) => cb({}), set: (_d, cb) => cb && cb() },
    },
  };

  function HTMLInputElement() {}
  HTMLInputElement.prototype = {};
  function HTMLTextAreaElement() {}
  HTMLTextAreaElement.prototype = {};

  const windowObj = {
    __MCA_INITIALIZED__: false,
    location: { href: 'https://supplier.meesho.com/panel/v3/new/cataloging/rpknx/catalogs/single/add' },
    HTMLInputElement,
    HTMLTextAreaElement,
    getComputedStyle: () => ({ display: 'block' }),
  };

  const sandbox = {
    window: windowObj,
    document,
    chrome,
    console: { log: () => {}, warn: () => {}, error: () => {} },
    setTimeout,
    clearTimeout,
    Event: MockEvent,
    MouseEvent: MockEvent,
    KeyboardEvent: MockEvent,
    PointerEvent: MockEvent,
    Node: { DOCUMENT_POSITION_FOLLOWING: 4 },
    CSS: { escape: (s) => s },
    MutationObserver: class { observe() {} disconnect() {} },
    HTMLInputElement,
    HTMLTextAreaElement,
    location: windowObj.location,
  };

  const code = fs.readFileSync(path.join(__dirname, '../content/content.js'), 'utf8');
  vm.runInNewContext(code, sandbox);

  const sendMessage = (msg) => new Promise((resolve) => {
    messageHandler(msg, {}, resolve);
  });

  return { sendMessage, document, body };
}

function makeNewUiDropdownGroup(body, label, placeholderText, options) {
  const grp = new MockElement('div', { role: 'group', 'aria-label': label });
  const btn = new MockElement('button', { type: 'button', 'aria-haspopup': 'listbox' }, placeholderText);
  grp.appendChild(btn);

  btn.addEventListener('click', () => {
    const existing = body.querySelector('[data-test-portal="' + label + '"]');
    if (existing) existing.remove();

    const portal = new MockElement('div', { 'data-test-portal': label, class: 'popover-portal' });
    const searchInput = new MockElement('input', { type: 'text', placeholder: 'Search' });
    const listbox = new MockElement('div', { role: 'listbox', 'aria-orientation': 'vertical' });

    const renderOptions = (filter = '') => {
      listbox.children = [];
      for (const optText of options) {
        if (!filter || optText.toLowerCase().includes(filter.toLowerCase())) {
          const opt = new MockElement('div', { role: 'option' }, optText);
          opt.addEventListener('click', () => {
            btn.textContent = `${optText} chevron-down`;
            portal.remove();
          });
          listbox.appendChild(opt);
        }
      }
    };
    renderOptions('');
    searchInput.addEventListener('input', () => renderOptions(searchInput.value));

    portal.appendChild(searchInput);
    portal.appendChild(listbox);
    body.appendChild(portal);
  });

  return { grp, btn };
}

test('New UI Tab 1: Detects new UI, ignores workflow stepper tabs, fills searchable dropdowns & inputs', async () => {
  const { sendMessage, body } = loadContentScript((doc, root) => {
    // Top stepper tablist
    const tablist = new MockElement('div', { role: 'tablist' });
    tablist.appendChild(new MockElement('button', { role: 'tab' }, '1 Product Images & Details Required'));
    tablist.appendChild(new MockElement('button', { role: 'tab' }, '2 Shipping & Price Required'));
    tablist.appendChild(new MockElement('button', { role: 'tab' }, '3 Variants Optional'));
    root.appendChild(tablist);

    // Tab 1 fields
    root.appendChild(makeNewUiDropdownGroup(root, 'Color', 'Select Color chevron-down', ['Black', 'Brown', 'Navy Blue']).grp);
    root.appendChild(makeNewUiDropdownGroup(root, 'Fabric', 'Select Fabric chevron-down', ['Cotton', 'Fleece', 'Polyester']).grp);
    root.appendChild(makeNewUiDropdownGroup(root, 'Net Quantity (N)', 'Select Net Quantity chevron-down', ['1', '2', '3']).grp);

    const wtGrp = new MockElement('div', { role: 'group', 'aria-label': 'Net Weight (gms)' });
    const wtInp = new MockElement('input', { type: 'number', role: 'spinbutton' });
    wtGrp.appendChild(wtInp);
    root.appendChild(wtGrp);

    // Breadcrumb sibling that Strategy D used to misidentify as a size row
    root.appendChild(new MockElement('div', {}, 'Catalog UploadAdd Single Catalog'));

    const nameGrp = new MockElement('div', { role: 'group', 'aria-label': 'Product Name' });
    const nameTxt = new MockElement('textarea', {});
    nameGrp.appendChild(nameTxt);
    root.appendChild(nameGrp);
  });

  const ping = await sendMessage({ type: 'PING' });
  assert.strictEqual(ping.uiVersion, 'new');
  assert.strictEqual(ping.formPresent, true);
  assert.strictEqual(ping.catalogs.length, 1, 'Stepper tabs must NOT be treated as 3 catalogs');

  const res = await sendMessage({
    type: 'AUTOFILL',
    payload: {
      overwriteExisting: true,
      template: {
        fields: {
          color: 'Brown',
          fabric: 'Fleece',
          netQuantity: '1',
          netWeight: '350',
          productName: 'Women Cozy Fleece Sweatshirt',
        },
        sizes: [{ size: 'M', inventory: '100', bustSize: '40' }],
      },
    },
  });

  assert.strictEqual(res.success, true);
  const report = res.reports[0].report;
  assert.strictEqual(report.uiVersion, 'new');
  assert.strictEqual(report.sizeReport, null, 'Tab 1 must not report bogus size rows from Net Weight or breadcrumbs');
  assert.ok(report.filled.includes('color'));
  assert.ok(report.filled.includes('fabric'));
  assert.ok(report.filled.includes('netQuantity'));
  assert.ok(report.filled.includes('netWeight'));
  assert.ok(report.filled.includes('productName'));
});

test('New UI Tab 2: Fills Gov Details (skips disabled Packer Details), Select Sizes dialog, Price/Stock & Size Chart tables', async () => {
  const { sendMessage, body } = loadContentScript((doc, root) => {
    const tablist = new MockElement('div', { role: 'tablist' });
    tablist.appendChild(new MockElement('button', { role: 'tab' }, '1 Product Images & Details Required'));
    tablist.appendChild(new MockElement('button', { role: 'tab' }, '2 Shipping & Price Required'));
    root.appendChild(tablist);

    root.appendChild(makeNewUiDropdownGroup(root, 'HSN Code', 'Select HSN Code chevron-down', ['61043200', '61102000']).grp);
    root.appendChild(makeNewUiDropdownGroup(root, 'GST Rate', 'Select GST Rate chevron-down', ['5', '18']).grp);
    root.appendChild(makeNewUiDropdownGroup(root, 'Country of Origin', 'Select Country chevron-down', ['India', 'China']).grp);

    const mfrGrp = new MockElement('div', { role: 'group', 'aria-label': 'Manufacturer Details' });
    mfrGrp.appendChild(new MockElement('textarea', {}));
    root.appendChild(mfrGrp);

    const pkrGrp = new MockElement('div', { role: 'group', 'aria-label': 'Packer Details' });
    pkrGrp.appendChild(new MockElement('textarea', { disabled: true }));
    root.appendChild(pkrGrp);

    // Select Sizes trigger -> div[role="button"][aria-haspopup="dialog"] (matching live Meesho DOM)
    const sizeGrp = new MockElement('div', { role: 'group', 'aria-label': 'Select Sizes' });
    const sizeBtn = new MockElement('div', { role: 'button', 'aria-haspopup': 'dialog', 'aria-expanded': 'false' }, 'Select Select Sizes');
    sizeGrp.appendChild(sizeBtn);
    root.appendChild(sizeGrp);

    // Tables (rendered after Apply)
    const priceTable = new MockElement('table', { 'aria-label': 'Price and stock details by size' });
    const pThead = new MockElement('thead');
    const pHdr = new MockElement('tr');
    ['Size', 'Meesho Price', 'MRP', 'Stock/Inventory'].forEach(h => pHdr.appendChild(new MockElement('th', {}, h)));
    pThead.appendChild(pHdr);
    priceTable.appendChild(pThead);
    const pTbody = new MockElement('tbody');
    priceTable.appendChild(pTbody);
    root.appendChild(priceTable);

    const chartTable = new MockElement('div', { role: 'table', 'aria-label': 'Size chart measurements' });
    const cHdr = new MockElement('div', { role: 'row' });
    ['Size', 'Bust Size (INCH)', 'Length Size (INCH)'].forEach(h => cHdr.appendChild(new MockElement('div', { role: 'columnheader' }, h)));
    chartTable.appendChild(cHdr);
    const cTbody = new MockElement('div', { role: 'rowgroup' });
    chartTable.appendChild(cTbody);
    root.appendChild(chartTable);

    sizeBtn.addEventListener('click', () => {
      const dialog = new MockElement('div', { role: 'dialog' });
      const listbox = new MockElement('div', { role: 'listbox', 'aria-multiselectable': 'true' });
      const selected = new Set();

      ['S', 'M', 'L', 'XL'].forEach(sz => {
        const opt = new MockElement('label', {}, sz);
        const cb = new MockElement('input', { type: 'checkbox' });
        opt.appendChild(cb);
        opt.addEventListener('click', () => {
          cb.checked = !cb.checked;
          if (cb.checked) selected.add(sz);
          else selected.delete(sz);
        });
        listbox.appendChild(opt);
      });

      const applyBtn = new MockElement('button', { type: 'button' }, 'Apply');
      applyBtn.addEventListener('click', () => {
        pTbody.children = [];
        cTbody.children = [];
        for (const sz of selected) {
          const pRow = new MockElement('tr');
          pRow.appendChild(new MockElement('td', {}, sz));
          const priceTd = new MockElement('td');
          priceTd.appendChild(new MockElement('input', { type: 'number', 'aria-label': `Meesho Price for size ${sz}`, value: '499' }));
          pRow.appendChild(priceTd);
          const mrpTd = new MockElement('td');
          mrpTd.appendChild(new MockElement('input', { type: 'number', 'aria-label': `MRP for size ${sz}`, value: '999' }));
          pRow.appendChild(mrpTd);
          const invTd = new MockElement('td');
          invTd.appendChild(new MockElement('input', { type: 'number', 'aria-label': `Stock/Inventory for size ${sz}` }));
          pRow.appendChild(invTd);
          pTbody.appendChild(pRow);

          const cRow = new MockElement('div', { role: 'row' });
          cRow.appendChild(new MockElement('div', { role: 'cell' }, sz));
          const bustTd = new MockElement('div', { role: 'cell', 'aria-label': 'Bust Size (INCH)' });
          bustTd.appendChild(makeNewUiDropdownGroup(root, 'Bust Size (INCH)', 'Select Bust Size (INCH) chevron-down', ['38', '40', '42']).grp);
          cRow.appendChild(bustTd);
          const lenTd = new MockElement('div', { role: 'cell', 'aria-label': 'Length Size (INCH)' });
          lenTd.appendChild(makeNewUiDropdownGroup(root, 'Length Size (INCH)', 'Select Length Size (INCH) chevron-down', ['24', '25', '26']).grp);
          cRow.appendChild(lenTd);
          cTbody.appendChild(cRow);
        }
        sizeBtn.textContent = Array.from(selected).join(', ');
        dialog.remove();
      });

      dialog.appendChild(listbox);
      dialog.appendChild(applyBtn);
      root.appendChild(dialog);
    });
  });

  const res = await sendMessage({
    type: 'AUTOFILL',
    payload: {
      overwriteExisting: true,
      template: {
        fields: {
          hsnCode: '61102000',
          gst: '5%',
          countryOfOrigin: 'India',
          manufacturerAddress: '123 Textile Park, Delhi',
          packerAddress: '123 Textile Park, Delhi',
        },
        sizes: [
          { size: 'S', inventory: '100', meeshoPrice: '499', returnDiscount: '25', mrp: '999', skuId: 'SW-S', bustSize: '38', lengthSize: '24', weightKg: '350' },
          { size: 'M', inventory: '25', meeshoPrice: '549', returnDiscount: '30', mrp: '1099', skuId: 'SW-M', bustSize: '40', lengthSize: '25', weightKg: '350' },
          { size: 'L', inventory: '50', meeshoPrice: '599', returnDiscount: '35', mrp: '1199', skuId: 'SW-L', bustSize: '42', lengthSize: '26', weightKg: '350' },
        ],
      },
    },
  });

  assert.strictEqual(res.success, true);
  const report = res.reports[0].report;
  assert.ok(report.filled.includes('hsnCode'));
  assert.ok(report.filled.includes('gst'));
  assert.ok(report.filled.includes('countryOfOrigin'));
  assert.ok(report.filled.includes('manufacturerAddress'));
  assert.ok(report.skipped.includes('packerAddress'), 'Disabled Packer Details should be skipped cleanly');
  assert.strictEqual(report.sizeReport.sizeControlFilled, true);
  assert.ok(report.sizeReport.filled >= 3, 'Should fill inventory, bustSize, and lengthSize');

  // Verify Meesho Price & MRP filled from template (and NOT overwritten by weightKg)
  const priceInput = body.querySelector('input[aria-label="Meesho Price for size M"]');
  assert.strictEqual(priceInput.value, '549', 'Meesho Price should fill from template');
  const mrpInput = body.querySelector('input[aria-label="MRP for size M"]');
  assert.strictEqual(mrpInput.value, '1099', 'MRP should fill from template');

  // Verify Capture merges Price/Stock row + Size Chart row into 1 size entry per size
  const cap = await sendMessage({ type: 'CAPTURE_FORM', payload: { catalogIndex: 0 } });
  assert.strictEqual(cap.sizes.length, 3, 'Should merge Price/Stock and Size Chart rows for all 3 selected sizes');
  const capM = cap.sizes.find(s => s.size === 'M');
  assert.strictEqual(capM.inventory, '25');
  assert.strictEqual(capM.meeshoPrice, '549');
  assert.strictEqual(capM.mrp, '1099');
  assert.strictEqual(capM.bustSize, '40');
  assert.strictEqual(capM.lengthSize, '25');
});

test('New UI Auto-Advance: Starts on Tab 1, clicks Next, mounts & fills Tab 2 in one AUTOFILL call', async () => {
  const { sendMessage } = loadContentScript((doc, root) => {
    const tablist = new MockElement('div', { role: 'tablist' });
    tablist.appendChild(new MockElement('button', { role: 'tab' }, '1 Product Images & Details Required'));
    tablist.appendChild(new MockElement('button', { role: 'tab' }, '2 Shipping & Price Required'));
    root.appendChild(tablist);

    const tab1Container = new MockElement('div', { id: 'tab1' });
    tab1Container.appendChild(makeNewUiDropdownGroup(root, 'Color', 'Select Color chevron-down', ['Navy Blue', 'Brown']).grp);
    const nextBtn = new MockElement('button', { type: 'button' }, 'Next');
    tab1Container.appendChild(nextBtn);
    root.appendChild(tab1Container);

    let tab2Mounted = false;
    nextBtn.addEventListener('click', () => {
      if (tab2Mounted) return;
      tab2Mounted = true;
      tab1Container.remove();
      const tab2Container = new MockElement('div', { id: 'tab2' });
      tab2Container.appendChild(makeNewUiDropdownGroup(root, 'HSN Code', 'Select HSN Code chevron-down', ['61043200']).grp);
      tab2Container.appendChild(makeNewUiDropdownGroup(root, 'GST Rate', 'Select GST Rate chevron-down', ['5', '18']).grp);
      const mfrGrp = new MockElement('div', { role: 'group', 'aria-label': 'Manufacturer Details' });
      mfrGrp.appendChild(new MockElement('textarea', {}));
      tab2Container.appendChild(mfrGrp);
      const sizeGrp = new MockElement('div', { role: 'group', 'aria-label': 'Select Sizes' });
      sizeGrp.appendChild(new MockElement('div', { role: 'button', 'aria-haspopup': 'dialog' }, 'Select Select Sizes'));
      tab2Container.appendChild(sizeGrp);
      root.appendChild(tab2Container);
    });
  });

  const res = await sendMessage({
    type: 'AUTOFILL',
    payload: {
      overwriteExisting: true,
      template: {
        fields: {
          color: 'Navy Blue',
          hsnCode: '61043200',
          gst: '5',
          manufacturerName: 'Jaitpur Extn-II, South East Delhi, Delhi, 110044',
        },
        sizes: [],
      },
    },
  });

  assert.strictEqual(res.success, true);
  const report = res.reports[0].report;
  assert.ok(report.filled.includes('color'), 'Tab 1 field should be filled');
  assert.ok(report.filled.includes('hsnCode'), 'Tab 2 HSN Code should be filled after clicking Next');
  assert.ok(report.filled.includes('gst'), 'Tab 2 GST Rate should be filled after clicking Next');
  assert.ok(report.filled.includes('manufacturerAddress'), 'Tab 2 Manufacturer Details should fallback to manufacturerName');
  assert.ok(!report.missing.includes('hsnCode'), 'HSN Code should not be reported missing after Tab 2 fills it');
});

test('Legacy UI: Detects legacy UI and routes to legacy handler without New UI interference', async () => {
  const { sendMessage } = loadContentScript((doc, root) => {
    const form = new MockElement('form', { class: 'legacy-catalog-form' });
    const gstLbl = new MockElement('label', { for: 'gst-inp' }, 'GST');
    const gstInp = new MockElement('select', { id: 'gst-inp' });
    const opt5 = new MockElement('option', { value: '5' }, '5%');
    opt5.value = '5';
    gstInp.options = [opt5];
    gstInp.selectedIndex = 0;
    form.appendChild(gstLbl);
    form.appendChild(gstInp);

    const wtLbl = new MockElement('label', { for: 'wt-inp' }, 'Net Weight');
    const wtInp = new MockElement('input', { id: 'wt-inp', type: 'number' });
    form.appendChild(wtLbl);
    form.appendChild(wtInp);

    root.appendChild(form);
  });

  const ping = await sendMessage({ type: 'PING' });
  assert.strictEqual(ping.uiVersion, 'legacy');

  const res = await sendMessage({
    type: 'AUTOFILL',
    payload: {
      overwriteExisting: true,
      template: { fields: { gst: '5%', netWeight: '250' }, sizes: [] },
    },
  });
  assert.strictEqual(res.success, true);
  assert.strictEqual(res.reports[0].report.uiVersion, undefined);
  assert.ok(res.reports[0].report.filled.includes('netWeight'));
});

(async () => {
  console.log('\n── New Meesho UI & Dual-Mode Simulation Tests ──');
  for (const t of asyncTests) {
    try {
      await t.fn();
      console.log('  ✅ PASS:', t.name);
      passed++;
    } catch (e) {
      console.error('  ❌ FAIL:', t.name, '-', e.message);
      failed++;
    }
  }
  console.log(`\n── Summary ──\nPassed: ${passed}  Failed: ${failed}`);
  if (failed > 0) process.exit(1);
})();
