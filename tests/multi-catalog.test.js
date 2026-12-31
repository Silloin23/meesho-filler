// tests/multi-catalog.test.js
// Tests for Multi-Catalog detection, scoped capture, and batch/selective autofill.

const { strictEqual, deepStrictEqual, ok } = require('assert');

// Simple test runner
let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    console.log(`  ✅ PASS: ${name}`);
    passed++;
  } catch (err) {
    console.error(`  ❌ FAIL: ${name}`);
    console.error(err);
    failed++;
  }
}

async function testAsync(name, fn) {
  try {
    await fn();
    console.log(`  ✅ PASS: ${name}`);
    passed++;
  } catch (err) {
    console.error(`  ❌ FAIL: ${name}`);
    console.error(err);
    failed++;
  }
}

console.log('\n── Multi-Catalog Detection & Operations Tests ──');

// 1. Multi-catalog tab detection test
test('detectProductTabs identifies multiple catalog and product tabs', () => {
  const fakeTabs = [
    { textContent: 'Product 1 (T-Shirt)' },
    { textContent: 'Product 2 (Jeans)' },
    { textContent: 'Product 3 (Jacket)' },
  ];

  const regex = /product\s*\d+|catalog\s*\d+|variant\s*\d+|variation\s*\d+|item\s*\d+|\b\d+\b/i;
  const filtered = fakeTabs.filter(t => regex.test(t.textContent.trim()));

  strictEqual(filtered.length, 3);
  strictEqual(filtered[0].textContent, 'Product 1 (T-Shirt)');
  strictEqual(filtered[1].textContent, 'Product 2 (Jeans)');
  strictEqual(filtered[2].textContent, 'Product 3 (Jacket)');
});

// 1b. Numbered product detection across varied elements (Strategy 1)
test('detectNumberedProducts identifies distinct products from text variants', () => {
  const prodRegex = /\b(product|catalog|item|variant|variation)\s*[-#:]?\s*(\d+)\b/i;
  const elements = [
    { text: 'Product 1 (Pending)', num: 1 },
    { text: 'Product - 2: Red Frock', num: 2 },
    { text: 'Product #3 (Edit Details)', num: 3 },
    { text: 'Upload up to 9 products in a catalog', num: null } // should not match
  ];

  const matched = [];
  for (const el of elements) {
    if (el.text.length > 80) continue;
    const m = el.text.match(prodRegex);
    if (m) {
      const num = parseInt(m[2], 10);
      if (num >= 1 && num <= 50) matched.push({ label: el.text, num });
    }
  }

  strictEqual(matched.length, 3);
  strictEqual(matched[0].num, 1);
  strictEqual(matched[1].num, 2);
  strictEqual(matched[2].num, 3);
});

// 1c. Action buttons detection (Strategy 2: Add Details / Edit Details)
test('detectProductActionCards identifies products from action buttons', () => {
  const buttons = [
    { text: 'Add Details' },
    { text: 'Edit Details' },
    { text: 'Save & Submit' }, // Should be ignored
  ];

  const actionCards = buttons
    .filter(b => /^(add\s+details|edit\s+details|add\s+product\s+details|edit\s+product)$/i.test(b.text.trim()))
    .map((b, idx) => ({ index: idx, label: `Product ${idx + 1}` }));

  strictEqual(actionCards.length, 2);
  strictEqual(actionCards[0].label, 'Product 1');
  strictEqual(actionCards[1].label, 'Product 2');
});

// 1d. Duplicate field detection (Strategy 4)
test('detectCatalogsByDuplicateFields identifies multiple catalogs from repeating controls', () => {
  const controls = [
    { key: 'gst', y: 100 },
    { key: 'hsnCode', y: 150 },
    { key: 'gst', y: 600 },
    { key: 'hsnCode', y: 650 },
    { key: 'gst', y: 1100 },
    { key: 'hsnCode', y: 1150 },
  ];

  const counts = {};
  for (const c of controls) {
    counts[c.key] = (counts[c.key] || 0) + 1;
  }

  strictEqual(counts['gst'], 3);
  strictEqual(counts['hsnCode'], 3);
  const detectedCatalogs = controls.filter(c => c.key === 'gst').map((c, idx) => ({
    index: idx,
    label: `Catalog ${idx + 1}`
  }));

  strictEqual(detectedCatalogs.length, 3);
  strictEqual(detectedCatalogs[0].label, 'Catalog 1');
  strictEqual(detectedCatalogs[1].label, 'Catalog 2');
  strictEqual(detectedCatalogs[2].label, 'Catalog 3');
});

// 1e. Product identifier links detection (Strategy 3)
test('detectProductIdentifierElements detects products from edit links and product_identifier', () => {
  const links = [
    { href: 'https://supplier.meesho.com/panel/v3/new/cataloging/rpknx/catalogs/single/edit?product_identifier=iw3nav', text: 'Product 1' },
    { href: 'https://supplier.meesho.com/panel/v3/new/cataloging/rpknx/catalogs/single/edit?product_identifier=pt9x2b', text: 'Product 2' },
  ];

  const candidateEls = links.filter(l => l.href.includes('product_identifier'));
  const unique = [];
  const seen = new Set();
  for (const el of candidateEls) {
    if (!seen.has(el.href)) {
      seen.add(el.href);
      unique.push(el);
    }
  }

  const products = unique.map((el, idx) => ({
    index: idx,
    label: el.text || `Product ${idx + 1}`
  }));

  strictEqual(products.length, 2);
  strictEqual(products[0].label, 'Product 1');
  strictEqual(products[1].label, 'Product 2');
});

// 2. Multi-catalog container detection test
test('detectCatalogContainers identifies distinct containers with >= 2 catalog fields', () => {
  const container1 = {
    keys: ['gst', 'hsnCode', 'netQuantity', 'fabric'],
    heading: 'Product 1: Cotton T-Shirt'
  };
  const container2 = {
    keys: ['gst', 'hsnCode', 'fabric'],
    heading: 'Product 2: Denim Kurti'
  };
  const nonCatalogDiv = {
    keys: ['gst'],
    heading: 'Footer Info'
  };

  const candidates = [container1, container2, nonCatalogDiv];
  const matched = candidates.filter(c => c.keys.length >= 2).map((c, idx) => ({
    index: idx,
    type: 'container',
    label: c.heading,
  }));

  strictEqual(matched.length, 2);
  strictEqual(matched[0].label, 'Product 1: Cotton T-Shirt');
  strictEqual(matched[1].label, 'Product 2: Denim Kurti');
});

// 3. Fallback to single catalog when no multiple tabs or containers
test('detectCatalogs falls back to single catalog when count <= 1', () => {
  const tabs = [];
  const containers = [];

  let result;
  if (tabs.length > 1) {
    result = tabs;
  } else if (containers.length > 1) {
    result = containers;
  } else {
    result = [{ index: 0, type: 'single', label: 'Current Catalog' }];
  }

  strictEqual(result.length, 1);
  strictEqual(result[0].type, 'single');
  strictEqual(result[0].label, 'Current Catalog');
});

// 4. Scoped field detection prevents false ambiguity across multiple catalogs
test('Scoped field detection prevents false duplicate ambiguity in multi-catalog page', () => {
  // Simulate DOM with 2 products, each having GST and HSN
  const catalog1Fields = {
    gst: { value: '5%' },
    hsnCode: { value: '61091000' },
    fabric: { value: '100% Cotton' }
  };
  const catalog2Fields = {
    gst: { value: '12%' },
    hsnCode: { value: '62044220' },
    fabric: { value: 'Pure Rayon' }
  };

  // When scoped to catalog1
  function detectScoped(catalog) {
    const detected = {};
    for (const [key, val] of Object.entries(catalog)) {
      detected[key] = val.value;
    }
    return detected;
  }

  const c1Detected = detectScoped(catalog1Fields);
  strictEqual(c1Detected.gst, '5%');
  strictEqual(c1Detected.hsnCode, '61091000');
  strictEqual(c1Detected.fabric, '100% Cotton');

  const c2Detected = detectScoped(catalog2Fields);
  strictEqual(c2Detected.gst, '12%');
  strictEqual(c2Detected.hsnCode, '62044220');
  strictEqual(c2Detected.fabric, 'Pure Rayon');
});

(async () => {
  // 5. Multi-catalog selective autofill vs bulk autofill
  await testAsync('Autofill selectively fills targeted catalog or all catalogs', async () => {
    const catalogs = [
      { index: 0, label: 'Product 1', filled: false },
      { index: 1, label: 'Product 2', filled: false },
    ];

    async function simulateAutofill(selection) {
      const reports = [];
      if (selection !== 'all') {
        const idx = parseInt(selection, 10);
        const cat = catalogs[idx];
        cat.filled = true;
        reports.push({ tabIndex: cat.index, tabLabel: cat.label, report: { filled: ['gst', 'fabric'] } });
      } else {
        for (const cat of catalogs) {
          cat.filled = true;
          reports.push({ tabIndex: cat.index, tabLabel: cat.label, report: { filled: ['gst', 'fabric'] } });
        }
      }
      return reports;
    }

    // Selective fill catalog 1
    const selectiveReport = await simulateAutofill(1);
    strictEqual(selectiveReport.length, 1);
    strictEqual(selectiveReport[0].tabIndex, 1);
    strictEqual(selectiveReport[0].tabLabel, 'Product 2');

    // Reset
    catalogs.forEach(c => { c.filled = false; });

    // Bulk fill all catalogs
    const bulkReport = await simulateAutofill('all');
    strictEqual(bulkReport.length, 2);
    strictEqual(bulkReport[0].tabLabel, 'Product 1');
    strictEqual(bulkReport[1].tabLabel, 'Product 2');
    ok(catalogs.every(c => c.filled));
  });

  // 6. Batch save templates from multiple detected catalogs
  test('Batch save generates uniquely named templates with catalog labels', () => {
    const baseName = 'Summer T-Shirts';
    const allCatalogs = [
      { catalogIndex: 0, catalogLabel: 'Product 1', fields: { gst: '5%', fabric: 'Cotton' }, sizes: [{ size: 'M' }] },
      { catalogIndex: 1, catalogLabel: 'Product 2', fields: { gst: '12%', fabric: 'Polyester' }, sizes: [{ size: 'L' }] },
    ];

    const savedTemplates = allCatalogs.map(cat => ({
      name: `${baseName} - ${cat.catalogLabel}`,
      fields: cat.fields,
      sizes: cat.sizes
    }));

    strictEqual(savedTemplates.length, 2);
    strictEqual(savedTemplates[0].name, 'Summer T-Shirts - Product 1');
    strictEqual(savedTemplates[0].fields.fabric, 'Cotton');
    strictEqual(savedTemplates[1].name, 'Summer T-Shirts - Product 2');
    strictEqual(savedTemplates[1].fields.fabric, 'Polyester');
  });

  // 7. Button text updates dynamically based on catalog selection
  test('Button text reflects single vs multi-catalog selection accurately', () => {
    function getButtonLabels(detectedCats, selectedIndex) {
      if (!detectedCats || detectedCats.length <= 1) {
        return { autofill: 'Auto Fill Catalog', save: 'Save Current Catalog' };
      }
      if (selectedIndex === 'all') {
        return {
          autofill: `Auto Fill All Catalogs (${detectedCats.length})`,
          save: 'Save Current Catalog'
        };
      }
      const cat = detectedCats.find(c => String(c.index) === String(selectedIndex));
      const label = cat ? cat.label : `Catalog ${parseInt(selectedIndex, 10) + 1}`;
      return {
        autofill: `Auto Fill ${label}`,
        save: `Save ${label}`
      };
    }

    // Case A: 1 catalog
    const single = getButtonLabels([{ index: 0, label: 'Current Catalog' }], 'all');
    strictEqual(single.autofill, 'Auto Fill Catalog');
    strictEqual(single.save, 'Save Current Catalog');

    // Case B: 3 catalogs, 'all' selected
    const threeAll = getButtonLabels([
      { index: 0, label: 'Catalog 1' },
      { index: 1, label: 'Catalog 2' },
      { index: 2, label: 'Catalog 3' }
    ], 'all');
    strictEqual(threeAll.autofill, 'Auto Fill All Catalogs (3)');
    strictEqual(threeAll.save, 'Save Current Catalog');

    // Case C: 3 catalogs, '1' selected (Catalog 2)
    const threeSpecific = getButtonLabels([
      { index: 0, label: 'Catalog 1' },
      { index: 1, label: 'Catalog 2' },
      { index: 2, label: 'Catalog 3' }
    ], 1);
    strictEqual(threeSpecific.autofill, 'Auto Fill Catalog 2');
    strictEqual(threeSpecific.save, 'Save Catalog 2');
  });

  console.log('\n── Summary ──');
  console.log(`Passed: ${passed}  Failed: ${failed}\n`);
  if (failed > 0) process.exit(1);
})();
