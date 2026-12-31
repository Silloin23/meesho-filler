// content/content.js — v2
// Self-contained IIFE. No ES module imports (MV3 content script limitation).
// Fix log:
//  - Added fitShape to FIELD_ALIASES
//  - Extended all aliases to match Meesho label variants (asterisks, extra words)
//  - Fixed ambiguity: inventory/kidsWeightKg in size rows must NOT be treated as
//    global fields (they are excluded from detectAllFields and handled separately)
//  - Fixed size-row detection: supports <tr> tables AND div/role="row" grids
//  - Fixed getLabel: prevents reading the input's own value as a label
//  - Fixed manufacturerAddress ambiguity: uses container-section comparison
//  - Fixed fillCustomDropdown: broader portal selectors + verify after fill
//  - Added per-field status objects with reason codes
//  - Added captureCustomDropdownValue for reading custom dropdown display text

(function () {
  'use strict';

  if (window.__MCA_INITIALIZED__) return;
  window.__MCA_INITIALIZED__ = true;

  // ── In-memory state ────────────────────────────────────────────────────────
  let draftData = {};
  let debounceTimer = null;
  const attachedElements = new WeakSet();
  let mutationObserver = null;
  const DEBOUNCE_MS = 800;

  // ── Unified field alias table ──────────────────────────────────────────────
  // ALL fields that can appear as standalone controls (not inside size rows).
  // Aliases are pre-normalized (lowercase, no parens, non-alnum→space, collapsed).
  const GLOBAL_FIELD_ALIASES = {
    gst: ['gst', 'gst ', 'gst percentage', 'gst rate', 'goods and services tax'],
    netWeight: ['net weight', 'net weight in grams', 'weight grams', 'net wt', 'net weight g', 'weight in grams'],
    hsnCode: ['hsn code', 'hsn', 'hsn no', 'hsn number', 'harmonized system nomenclature'],
    netQuantity: ['net quantity', 'net quantity n', 'net qty', 'quantity n', 'net quantity pieces'],
    genericName: ['generic name', 'generic product name', 'product generic name'],
    countryOfOrigin: ['country of origin', 'country', 'origin country', 'made in', 'manufactured in'],
    fabric: ['fabric', 'fabric type', 'material', 'fabric material', 'cloth material', 'garment fabric', 'base fabric', 'primary fabric', 'top fabric', 'bottom fabric'],
    manufacturerAddress: ['manufacturer address', 'manufacturer importer address', 'importer address', 'manufacturer or importer address', 'manufacturer details'],
    manufacturerPincode: ['manufacturer pincode', 'manufacturer pin code', 'pincode', 'pin code', 'zip code', 'postal code'],
    fitShape: ['fit shape', 'fit', 'shape', 'fit type', 'garment fit', 'fit or shape'],
    type: ['type', 'garment type', 'product type', 'top type', 'bottom type', 'dress type', 'kurta type', 'apparel type'],
    length: ['length', 'garment length', 'dress length', 'top length'],
    neckCollar: ['neck collar', 'neck collar type', 'neck or collar', 'neck neckline', 'collar neck', 'neck type', 'collar type', 'neckline type', 'neck', 'collar', 'neckline'],
    patternAndPrint: ['pattern and print', 'pattern print', 'print or pattern type', 'print and pattern', 'print pattern', 'pattern or print', 'print'],
    patternType: ['pattern type', 'garment pattern type', 'print type', 'pattern', 'design', 'top pattern', 'bottom pattern'],
    sleeveLength: ['sleeve length', 'sleeve type', 'sleeves', 'sleeve'],
    sleeveStyling: ['sleeve styling', 'sleeve style', 'styling sleeve', 'sleeve design'],
    surfaceStyling: ['surface styling', 'surface styling ornamentation', 'surface styling or ornamentation', 'ornamentation', 'surface ornamentation', 'surface design'],
    color: ['color', 'colour', 'garment color', 'product color', 'shade', 'base color', 'top color', 'bottom color'],
    closure: ['closure', 'closure type', 'garment closure', 'dress closure', 'front closure', 'closure style', 'fastening', 'back closure', 'button closure', 'zip closure', 'zipper closure'],
    pocketStyle: ['pocket style', 'pocket', 'pockets', 'pocket type', 'pocket design', 'number of pockets', 'pocket detail', 'pockets style', 'front pocket', 'side pocket'],
    productName: ['product name', 'item name', 'title', 'product title'],
    styleCode: ['style code product id optional', 'style code product id', 'style code', 'product id', 'style id', 'sku', 'sku id'],
    manufacturerName: ['manufacturer name', 'maker name', 'producer name'],
    packerName: ['packer name'],
    packerAddress: ['packer address', 'packer details'],
    packerPincode: ['packer pincode', 'packer pin code'],
    importerName: ['importer name'],
    importerAddress: ['importer address'],
    // Legacy backward-compatibility fallbacks
    neck: ['neck legacy'],
    pattern: ['pattern legacy'],
  };

  // Size-row specific fields (searched only inside size table rows)
  const SIZE_FIELD_ALIASES = {
    inventory: ['inventory', 'qty', 'quantity', 'stock', 'available quantity', 'available stock', 'available inventory'],
    bustSize: ['bust size inch', 'bust size in inch', 'bust size in', 'bust size', 'bust inch', 'bust in', 'bust', 'top bust size', 'bottom bust size'],
    chestSize: ['chest size inch', 'chest size in inch', 'chest size in', 'chest size', 'chest inch', 'chest in', 'chest', 'top chest size', 'bottom chest size', 'chest size inch optional'],
    lengthSize: ['length size inch', 'length size in inch', 'length size in', 'length size', 'length inch', 'length in', 'length', 'garment length inch', 'garment length', 'top length size', 'bottom length size'],
    hipSize: ['hip size inch', 'hip size in inch', 'hip size in', 'hip size', 'hip inch', 'hip in', 'hip', 'top hip size', 'bottom hip size'],
    shoulderSize: ['shoulder size inch', 'shoulder size in inch', 'shoulder size in', 'shoulder size', 'shoulder inch', 'shoulder in', 'shoulder'],
    waistSize: ['waist size inch', 'waist size in inch', 'waist size in', 'waist size', 'waist inch', 'waist in', 'waist', 'top waist size', 'bottom waist size'],
    weightKg: ['weight kg', 'wt kg', 'weight in kg', 'weight in kgs', 'weight kilogram', 'kids weight in kgs kilogram', 'kids weight in kgs', 'kids weight kilogram', 'kids weight', 'wt', 'weight'],
    kidsWeightKg: ['kids weight in kgs kilogram', 'kids weight in kgs', 'kids weight kilogram', 'kids weight', 'weight kg', 'weight in kgs', 'weight kilogram', 'weight in kg'],
    meeshoPrice:  ['meesho price'],
    returnDiscount: ['wrong defective return discount', 'return discount', 'defective return discount'],
    mrp:          ['mrp'],
    skuId:        ['sku id optional', 'sku id'],
  };

  const SIZE_ROW_FIELDS = [
    'inventory',
    'meeshoPrice',
    'returnDiscount',
    'mrp',
    'skuId',
    'chestSize',
    'bustSize',
    'lengthSize',
    'hipSize',
    'shoulderSize',
    'waistSize',
    'weightKg',
  ];

  // Dropdown fields — use click-open strategy
  const CUSTOM_DROPDOWN_KEYS = new Set([
    'gst', 'hsnCode', 'netQuantity', 'genericName', 'countryOfOrigin', 'fabric',
    'fitShape', 'type', 'length', 'neckCollar', 'patternAndPrint', 'patternType',
    'sleeveLength', 'sleeveStyling', 'surfaceStyling', 'neck', 'pattern',
    'color', 'closure', 'pocketStyle', 'chestSize', 'bustSize', 'lengthSize', 'hipSize', 'shoulderSize', 'waistSize'
  ]);

  // Build reverse alias maps
  const globalAliasMap = new Map();
  for (const [key, aliases] of Object.entries(GLOBAL_FIELD_ALIASES)) {
    for (const alias of aliases) globalAliasMap.set(alias, key);
  }

  // ── Size text & zero-width character sanitization ─────────────────────────
  function sanitizeSizeText(rawText) {
    if (!rawText) return '';
    return rawText
      .replace(/[\u200B-\u200D\uFEFF]/g, '')
      .replace(/\u00A0/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  // ── Label normalization ────────────────────────────────────────────────────
  function normalizeLabel(str) {
    if (!str) return '';
    return str
      .replace(/[\u200B-\u200D\uFEFF]/g, '')
      .replace(/\u00A0/g, ' ')
      .toLowerCase()
      .replace(/\*+/g, '')                   // strip asterisks (required markers)
      .replace(/\(.*?\)/g, '')               // remove parentheticals (KILOGRAM), (N)
      .replace(/[^a-z0-9\s]/g, ' ')         // replace punctuation with space
      .replace(/\s+/g, ' ')
      .trim();
  }

  // ── Development diagnostics logger ─────────────────────────────────────────
  // Safe logging: never logs cookies, tokens, or unrelated sensitive data.
  function sanitizeLabelForLog(str) {
    if (!str) return '';
    return str.replace(/[\r\n\t]+/g, ' ').replace(/[^\x20-\x7E]/g, '').trim().slice(0, 60);
  }

  function logDiagnostics(info) {
    console.log('[MeeshoAutoFill Diagnostics]', JSON.stringify({
      fieldId: info.fieldId || 'unknown',
      targetTag: info.targetTag || 'unknown',
      inputType: info.inputType || 'text',
      sanitizedLabel: sanitizeLabelForLog(info.sanitizedLabel),
      valueBefore: info.valueBefore !== undefined ? String(info.valueBefore).slice(0, 40) : '',
      valueAfter: info.valueAfter !== undefined ? String(info.valueAfter).slice(0, 40) : '',
      verificationResult: info.verificationResult || 'UNKNOWN',
      reason: info.reason || '',
    }));
  }

  function logSizeDiagnostics(info) {
    console.log('[MeeshoAutoFill Diagnostics Size]', JSON.stringify({
      domSizeLabel: sanitizeLabelForLog(info.domSizeLabel),
      normDomLabel: info.normDomLabel || '',
      templateSizeLabel: sanitizeLabelForLog(info.templateSizeLabel),
      normTemplateLabel: info.normTemplateLabel || '',
      field: info.field || '',
      controlType: info.controlType || '',
      targetValue: info.targetValue !== undefined ? String(info.targetValue).slice(0, 40) : '',
      valueBefore: info.valueBefore !== undefined ? String(info.valueBefore).slice(0, 40) : '',
      valueAfter: info.valueAfter !== undefined ? String(info.valueAfter).slice(0, 40) : '',
      result: info.result || '',
      reason: info.reason || '',
    }));
  }

  // ── Size validation & canonical normalization ──────────────────────────────
  function isInvalidSizeLabel(rawText) {
    if (!rawText) return true;
    const clean = sanitizeSizeText(rawText);
    if (!clean) return true;
    const t = clean.toLowerCase();
    if (t.length > 80) return true;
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
      .replace(/^(sizes?|age)\s*[:\-–—]?\s*/i, '')
      .replace(/\(.*?\)/g, '')
      .replace(/(\d+)\s*(?:-|to|–|—)\s*(\d+)/g, '$1-$2')
      .replace(/(\d+(?:-\d+)?)\s*(?:yrs|yr|y|years)\b/gi, '$1 years')
      .replace(/(\d+(?:-\d+)?)\s*(?:months|month|mo|mon)\b/gi, '$1 months')
      .replace(/\b(free\s*size|freesize|free|fs|one\s*size|os)\b/gi, 'free size')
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

  // ── Known Meesho Sizes Set for Fast Option Identification ─────────────────
  const KNOWN_MEESHO_SIZES = new Set([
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
    '0-2 m', '2-4 m', '4-6 m', '3 m', '0-3 m', '0-6 m', '3-6 m', '6-9 m', '6-12 m', '9-12 m', '12-18 m', '18-24 m',
    // Kids Year Sizes
    '0-1 years', '1-2 years', '2-3 years', '3-4 years',
    '4-5 years', '5-6 years', '6-7 years', '7-8 years',
    '8-9 years', '9-10 years', '10-11 years', '11-12 years',
    '12-13 years', '13-14 years', '14-15 years', '15-16 years',
    '0-1 y', '1-2 y', '2-3 y', '3-4 y', '4-5 y', '5-6 y', '6-7 y', '7-8 y', '8-9 y', '9-10 y', '10-11 y', '11-12 y', '12-13 y', '13-14 y', '14-15 y', '15-16 y',
  ]);

  function buildTemplateSizeMap(templateSizes) {
    const map = new Map();
    if (!Array.isArray(templateSizes)) return map;
    for (const entry of templateSizes) {
      const label = entry.sizeLabel || entry.size || '';
      const key = normalizeSizeLabel(label);
      if (key) map.set(key, entry);
    }
    return map;
  }

  function matchSizeLabel(domLabel, templateSizeMap) {
    if (isInvalidSizeLabel(domLabel)) return null;
    const normalized = normalizeSizeLabel(domLabel);
    if (!normalized) return null;

    if (templateSizeMap.has(normalized)) {
      return templateSizeMap.get(normalized);
    }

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

  // ── Accessible label extraction ────────────────────────────────────────────
  // Prevents reading the element's own value as its label.
  function getLabel(el) {
    if (!el || typeof el.getAttribute !== 'function') return '';
    // 1. aria-labelledby
    const lblBy = el.getAttribute('aria-labelledby');
    if (lblBy) {
      const t = document.getElementById(lblBy);
      if (t && !t.contains(el)) return t.textContent.trim();
    }
    // 2. aria-label
    const ariaLabel = el.getAttribute('aria-label');
    if (ariaLabel && ariaLabel.trim()) return ariaLabel.trim();
    // 3. id-linked <label>
    const id = el.id;
    if (id) {
      const linked = document.querySelector('label[for="' + CSS.escape(id) + '"]');
      if (linked) return linked.textContent.trim();
    }
    // 4. Wrapping <label> — but only use the label's direct text, not all descendants
    const wrapLabel = el.closest('label');
    if (wrapLabel) {
      // Get text without the input's own value contribution
      const clone = wrapLabel.cloneNode(true);
      clone.querySelectorAll('input, textarea, select').forEach(n => n.remove());
      const t = clone.textContent.trim();
      if (t) return t;
    }
    // 4b. Wrapping role="group" (New Meesho UI uses role="group" with aria-label or label child)
    const group = el.closest?.('[role="group"]');
    if (group) {
      const groupAria = group.getAttribute('aria-label');
      if (groupAria && groupAria.trim()) return groupAria.trim();
      const groupLblBy = group.getAttribute('aria-labelledby');
      if (groupLblBy) {
        const t = document.getElementById(groupLblBy);
        if (t && !t.contains(el) && t.textContent?.trim()) return t.textContent.trim();
      }
      for (const child of group.children) {
        if (child === el || child.contains(el)) continue;
        if (!child.querySelector('input, textarea, select, button[aria-haspopup]')) {
          const t = child.textContent?.trim();
          if (t && t.length < 120) return t;
        }
      }
    }
    // 5. Nearby sibling / ancestor text (walk up max 6 levels)
    return findNearbyLabelText(el);
  }

  function findNearbyLabelText(el) {
    let node = el;
    for (let depth = 0; depth < 6; depth++) {
      node = node.parentElement;
      if (!node) break;

      // Check siblings that come BEFORE the element
      for (const child of node.children) {
        if (child === el || child.contains(el)) break;
        if (child.tagName === 'LABEL' || /label|title|header/i.test(child.className)) {
          const t = child.textContent.trim();
          if (t && t.length < 120) return t;
        }
        // Generic text-only sibling
        const t = child.textContent.trim();
        if (t && t.length < 120 && !child.querySelector('input,textarea,select')) return t;
      }
    }
    return el.getAttribute('placeholder') || '';
  }

  function lookupGlobalKey(normalized) {
    return globalAliasMap.get(normalized) || null;
  }

  // ── Draft recording ────────────────────────────────────────────────────────
  function extractLiveSizeRows(scope = document) {
    const domRows = detectSizeRows(scope);
    let targetRows = Array.isArray(domRows) ? [...domRows] : [];
    const hasCheckboxes = targetRows.some(r => r.checkboxEl);
    if (hasCheckboxes) {
      const anyChecked = targetRows.some(r => r.checkboxEl && (r.checkboxEl.checked || r.checkboxEl.getAttribute?.('aria-checked') === 'true'));
      if (anyChecked) {
        targetRows = targetRows.filter(r => r.checkboxEl && (r.checkboxEl.checked || r.checkboxEl.getAttribute?.('aria-checked') === 'true'));
      }
    }
    const pillSizes = (typeof detectSelectedSizes === 'function' ? detectSelectedSizes(scope) : []) || [];
    for (const ps of pillSizes) {
      const normPs = normalizeSizeLabel(ps.sizeLabel);
      if (!targetRows.some(r => normalizeSizeLabel(r.sizeLabel) === normPs)) {
        targetRows.push(ps);
      }
    }
    const mappedRows = targetRows.map(row => {
      const refreshed = row.rowEl ? findRowControls(row.rowEl) : null;
      const controls = {
        ...row,
        fields: {
          ...(row.fields || {}),
        },
        inventoryEl: refreshed?.inventoryEl || row.inventoryEl,
        chestSizeEl: refreshed?.chestSizeEl || row.chestSizeEl,
        bustSizeEl: refreshed?.bustSizeEl || row.bustSizeEl,
        lengthSizeEl: refreshed?.lengthSizeEl || row.lengthSizeEl,
        hipSizeEl: refreshed?.hipSizeEl || row.hipSizeEl,
        shoulderSizeEl: refreshed?.shoulderSizeEl || row.shoulderSizeEl,
        waistSizeEl: refreshed?.waistSizeEl || row.waistSizeEl,
        weightEl: refreshed?.weightEl || row.weightEl,
        weightKgEl: refreshed?.weightKgEl || row.weightKgEl,
      };
      if (refreshed?.fields) {
        for (const [k, v] of Object.entries(refreshed.fields)) {
          if (v) controls.fields[k] = v;
        }
      }

      const sizeClean = sanitizeSizeText(row.sizeLabel);
      const wt = readControlValue(controls.weightKgEl || controls.weightEl || controls.fields?.weightKg);
      const invVal = readControlValue(controls.inventoryEl || controls.fields?.inventory);
      const priceVal = readControlValue(controls.fields?.meeshoPrice);
      const discVal = readControlValue(controls.fields?.returnDiscount);
      const mrpVal = readControlValue(controls.fields?.mrp);
      const skuVal = readControlValue(controls.fields?.skuId);
      const chestVal = readControlValue(controls.chestSizeEl || controls.fields?.chestSize);
      const bustVal = readControlValue(controls.bustSizeEl || controls.fields?.bustSize);
      const lengthVal = readControlValue(controls.lengthSizeEl || controls.fields?.lengthSize);
      const hipVal = readControlValue(controls.hipSizeEl || controls.fields?.hipSize);
      const shoulderVal = readControlValue(controls.shoulderSizeEl || controls.fields?.shoulderSize);
      const waistVal = readControlValue(controls.waistSizeEl || controls.fields?.waistSize);

      const finalChest = chestVal || bustVal;
      const finalBust = bustVal || chestVal;

      return {
        size: sizeClean,
        sizeLabel: sizeClean,
        inventory: invVal,
        meeshoPrice: priceVal,
        returnDiscount: discVal,
        mrp: mrpVal,
        skuId: skuVal,
        chestSize: finalChest,
        bustSize: finalBust,
        lengthSize: lengthVal,
        hipSize: hipVal,
        shoulderSize: shoulderVal,
        waistSize: waistVal,
        weightKg: wt,
        kidsWeightKg: wt,
      };
    }).filter(s => (s.size || s.sizeLabel) && !isInvalidSizeLabel(s.size || s.sizeLabel));

    // Merge rows with the same normalized size label (e.g. New UI Price/Stock table + Size Chart table)
    const mergedBySize = new Map();
    for (const entry of mappedRows) {
      const norm = normalizeSizeLabel(entry.size || entry.sizeLabel);
      if (!mergedBySize.has(norm)) {
        mergedBySize.set(norm, { ...entry });
      } else {
        const existing = mergedBySize.get(norm);
        for (const k of ['inventory', 'meeshoPrice', 'returnDiscount', 'mrp', 'skuId', 'chestSize', 'bustSize', 'lengthSize', 'hipSize', 'shoulderSize', 'waistSize', 'weightKg', 'kidsWeightKg']) {
          if (!existing[k] && entry[k]) existing[k] = entry[k];
        }
      }
    }
    return Array.from(mergedBySize.values());
  }

  function onFieldChange(event) {
    const el = event.target;
    const raw = getLabel(el);
    const key = lookupGlobalKey(normalizeLabel(raw));
    if (key) {
      if (!draftData.fields) draftData.fields = {};
      draftData.fields[key] = el.value !== undefined ? el.value : el.textContent;
      draftData[key] = draftData.fields[key]; // Keep top-level compatibility
    }

    // Capture size row updates if this event happened inside a size row or table
    try {
      const inRowOrTable = el.closest('tr, [role="row"], table, [role="table"], [role="grid"], .size-row, [class*="size" i]');
      if (inRowOrTable) {
        const liveSizes = extractLiveSizeRows();
        if (liveSizes.length > 0) {
          draftData.sizes = liveSizes;
        }
      }
    } catch (_) { }

    scheduleDraftSave();
  }

  function onSizeElementInteraction() {
    setTimeout(() => {
      try {
        const liveSizes = extractLiveSizeRows();
        if (liveSizes.length > 0) {
          draftData.sizes = liveSizes;
        }
      } catch (_) { }
      scheduleDraftSave();
    }, 60);
  }

  function isExtensionValid() {
    try {
      return typeof chrome !== 'undefined' && !!chrome.runtime && !!chrome.runtime.id;
    } catch (_) {
      return false;
    }
  }

  function cleanupOrphanedContentScript() {
    clearTimeout(debounceTimer);
    try {
      if (mutationObserver) {
        mutationObserver.disconnect();
        mutationObserver = null;
      }
    } catch (_) { }
  }

  function scheduleDraftSave() {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      if (!isExtensionValid()) {
        cleanupOrphanedContentScript();
        return;
      }
      try {
        chrome.runtime.sendMessage(
          {
            type: 'SAVE_DRAFT',
            payload: {
              fields: draftData.fields || draftData,
              sizes: draftData.sizes || [],
              updatedAt: new Date().toISOString()
            }
          },
          () => {
            try {
              if (chrome.runtime?.lastError) { }
            } catch (_) { }
          }
        );
      } catch (err) {
        cleanupOrphanedContentScript();
      }
    }, DEBOUNCE_MS);
  }

  const CONTROL_SELECTOR = 'input:not([type="hidden"]):not([type="password"]):not([type="submit"]):not([type="button"]),' +
    'textarea, select, [role="combobox"], [role="textbox"], [role="button"][aria-haspopup],' +
    '[aria-haspopup="listbox"], [aria-haspopup="true"], [contenteditable="true"]';

  const SIZE_INTERACTIVE_SELECTOR = '.size-pill, .size-chip, [class*="size-pill"], [class*="size-chip"], ' +
    'button[class*="size" i], [role="button"][class*="size" i], [role="checkbox"][class*="size" i], ' +
    '[role="radio"][class*="size" i], input[type="checkbox"][name*="size" i], input[type="checkbox"][id*="size" i], ' +
    'tr input[type="checkbox"], [role="row"] input[type="checkbox"], .size-table input[type="checkbox"]';

  function attachListeners() {
    for (const el of document.querySelectorAll(CONTROL_SELECTOR)) {
      if (attachedElements.has(el)) continue;
      const raw = getLabel(el);
      const isGlobal = raw && !!lookupGlobalKey(normalizeLabel(raw));
      const inRow = !!el.closest('tr, [role="row"], table, [role="table"], [role="grid"], .size-row, [class*="size" i]');
      if (!isGlobal && !inRow) continue;
      el.addEventListener('input', onFieldChange);
      el.addEventListener('change', onFieldChange);
      attachedElements.add(el);
    }

    for (const el of document.querySelectorAll(SIZE_INTERACTIVE_SELECTOR)) {
      if (attachedElements.has(el)) continue;
      el.addEventListener('click', onSizeElementInteraction);
      el.addEventListener('change', onSizeElementInteraction);
      attachedElements.add(el);
    }
  }

  function startObserver() {
    if (mutationObserver) return;
    mutationObserver = new MutationObserver(() => attachListeners());
    mutationObserver.observe(document.body, { childList: true, subtree: true });

    document.addEventListener('click', (e) => {
      try {
        if (e.target.closest?.('[role="option"], [role="menuitem"], .MuiMenuItem-root, [class*="option" i], [class*="item" i], .size-pill, .size-chip, [class*="size-pill"], [class*="size-chip"]')) {
          onSizeElementInteraction();
        }
      } catch (_) { }
    }, true);
  }

  // ── Element resolution & section analysis ──────────────────────────────────
  function resolveInputElement(el) {
    if (!el) return null;
    if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') {
      return el;
    }
    const inner = el.querySelector('input:not([type="hidden"]):not([type="submit"]):not([type="button"]), textarea, select');
    return inner || el;
  }

  function getSectionHeading(el) {
    let curr = el;
    for (let i = 0; i < 10; i++) {
      curr = curr?.parentElement;
      if (!curr || curr === document.body) break;

      if (curr.tagName === 'FIELDSET') {
        const legend = curr.querySelector('legend');
        if (legend && legend.textContent.trim()) return legend.textContent.trim();
      }

      const headings = curr.querySelectorAll('h1, h2, h3, h4, h5, h6, [class*="heading" i], [class*="title" i], [class*="header" i]');
      for (const h of headings) {
        if (h.contains(el)) continue;
        const text = h.textContent.trim();
        if (text && text.length < 100) return text;
      }

      const ariaLabel = curr.getAttribute('aria-label') || curr.getAttribute('data-section') || curr.getAttribute('id') || '';
      if (ariaLabel && /manufactur|packer|import/i.test(ariaLabel)) return ariaLabel;
    }
    return '';
  }

  function resolveManufacturerAddress(candidates) {
    const scored = candidates.map((c, idx) => {
      const el = resolveInputElement(c.el);
      const heading = getSectionHeading(el);
      const normHeading = normalizeLabel(heading);
      const normLabel = normalizeLabel(c.rawLabel);
      let score = 0;

      // 1. Ancestor section heading scoring
      if (normHeading.includes('manufacturer') || normHeading.includes('manufacture') || normHeading.includes('mfr')) {
        score += 15;
      }
      if (normHeading.includes('packer') || normHeading.includes('packaging')) {
        score -= 12;
      }
      if (normHeading.includes('importer') || normHeading.includes('import')) {
        score -= 12;
      }

      // 2. Accessible label scoring
      if (normLabel.includes('manufacturer')) {
        score += 10;
      }
      if (normLabel.includes('packer') || normLabel.includes('importer')) {
        score -= 10;
      }

      // 3. Control type preference
      if (el.tagName === 'TEXTAREA') {
        score += 8;
      }

      // 4. Element visibility
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        score += 5;
      }

      return {
        index: idx,
        candidate: c,
        el,
        score,
        sectionHeading: heading || 'Unspecified Section',
        label: c.rawLabel,
      };
    });

    scored.sort((a, b) => b.score - a.score);

    const best = scored[0];
    const second = scored[1];

    if (best && (!second || (best.score >= 10 && best.score - second.score >= 5))) {
      return {
        resolved: true,
        element: best.el,
        sectionHeading: best.sectionHeading,
        candidates: scored,
      };
    }

    return {
      resolved: false,
      candidates: scored.map(s => ({
        index: s.index,
        label: s.label,
        sectionHeading: s.sectionHeading,
        tagName: s.el.tagName,
        el: s.el,
      })),
      allScored: scored,
    };
  }

  let lastDetectionState = { detected: {}, ambiguous: {}, ambiguousCandidates: {} };

  // ── Field detection ────────────────────────────────────────────────────────
  // Returns {detected: {key→el}, ambiguous: {key→count}, ambiguousCandidates: {key→[...]}}
  function detectAllFields(scope = document) {
    const detailMap = {};   // key → [{el, rawLabel}]
    const root = (scope && scope.querySelectorAll) ? scope : document;

    for (const el of root.querySelectorAll(CONTROL_SELECTOR)) {
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) continue;
      if (isSubmitButton(el)) continue;

      const raw = getLabel(el);
      if (!raw) continue;
      const key = lookupGlobalKey(normalizeLabel(raw));
      if (!key) continue;

      // Resolve wrapper div to underlying input/textarea
      const targetEl = resolveInputElement(el);
      if (isSubmitButton(targetEl)) continue;

      if (!detailMap[key]) detailMap[key] = [];
      detailMap[key].push({ el: targetEl, rawLabel: raw });
    }

    const detected = {};
    const ambiguous = {};
    const ambiguousCandidates = {};

    for (const [key, candidates] of Object.entries(detailMap)) {
      // De-duplicate by underlying DOM element reference
      const unique = [...new Map(candidates.map(c => [c.el, c])).values()];

      if (unique.length === 1) {
        detected[key] = unique[0].el;
      } else if (key === 'manufacturerAddress') {
        const resolution = resolveManufacturerAddress(unique);
        if (resolution.resolved) {
          detected[key] = resolution.element;
        } else {
          ambiguous[key] = unique.length;
          ambiguousCandidates[key] = resolution.candidates;
        }
      } else {
        ambiguous[key] = unique.length;
        ambiguousCandidates[key] = unique.map((c, idx) => ({
          index: idx,
          label: c.rawLabel,
          sectionHeading: getSectionHeading(c.el) || 'Section ' + (idx + 1),
          tagName: c.el.tagName,
          el: c.el,
        }));
      }
    }

    lastDetectionState = { detected, ambiguous, ambiguousCandidates };
    return { detected, ambiguous, ambiguousCandidates };
  }

  // ── Dropdown option helpers ────────────────────────────────────────────────
  function isPlaceholderOption(text) {
    if (!text) return true;
    let clean = text.replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
    clean = clean.replace(/^[-–—\s*.:]+/, '').replace(/[-–—\s*.:]+$/, '').trim();
    if (!clean || clean === '--' || clean === '-' || clean === 'none' || clean === 'n/a') return true;
    return /^(select|choose|search|pick|please select|select an option|select option|choose option|choose an option|all|any)\b/i.test(clean) ||
      /^(select|choose)\s+[a-z0-9\s\/\-_]+$/i.test(clean);
  }

  function normalizeOptionText(text) {
    if (!text) return '';
    return text
      .replace(/[\u200B-\u200D\uFEFF]/g, '')
      .replace(/\u00A0/g, ' ')
      .toLowerCase()
      .replace(/\*+/g, '')
      .replace(/[^a-z0-9\s\.\-]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  // ── Custom dropdown value reader ───────────────────────────────────────────
  function cleanMeasurementValue(val) {
    if (!val) return '';
    const str = String(val).replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
    if (isPlaceholderOption(str)) return '';
    const m = str.match(/^(\d+(?:\.\d+)?)\s*(?:\(inch\)|\(inches\)|\(in\)|inch|inches|in|"|'')?$/i);
    if (m) return m[1];
    return str;
  }

  function readCustomDropdownValue(el) {
    if (!el) return '';

    // If el is a wrapper or cell, inspect the inner trigger first
    const innerTrigger = el.matches?.('[role="combobox"], [aria-haspopup], [class*="MuiSelect-select"]')
      ? el
      : (el.querySelector?.('[role="combobox"], [aria-haspopup], [class*="MuiSelect-select"], [class*="select" i]') || el);

    // 0. Hidden or inner input value
    const innerInp = innerTrigger.querySelector ? innerTrigger.querySelector('input') : (el.querySelector ? el.querySelector('input') : null);
    if (innerInp && innerInp.value && !isPlaceholderOption(innerInp.value)) {
      return innerInp.value.trim();
    }

    // 1. Direct input value property
    if (innerTrigger.tagName === 'INPUT' || innerTrigger.tagName === 'SELECT' || innerTrigger.tagName === 'TEXTAREA') {
      const v = innerTrigger.value !== undefined ? String(innerTrigger.value).trim() : '';
      if (v && !isPlaceholderOption(v)) return v;
    }

    // 2. data-value attribute
    const dataVal = innerTrigger.getAttribute?.('data-value') || innerTrigger.getAttribute?.('value') || el.getAttribute?.('data-value');
    if (dataVal && !isPlaceholderOption(dataVal)) return String(dataVal).trim();

    // 3. Selected span, label, or value container
    const span = innerTrigger.querySelector ? innerTrigger.querySelector('[class*="value" i], [class*="selected" i], [class*="label" i], [class*="text" i], [class*="Value" i]') : null;
    if (span) {
      const spanText = (span.textContent || '').replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
      if (spanText && !isPlaceholderOption(spanText)) return spanText;
    }

    // 4. Clean text content (stripping svg, decorative icons, hidden nodes, but keeping dropdown triggers)
    let text = '';
    if (innerTrigger.cloneNode) {
      const clone = innerTrigger.cloneNode(true);
      clone.querySelectorAll('svg, [aria-hidden="true"], script, style').forEach(n => n.remove());
      clone.querySelectorAll('button:not([role="combobox"]):not([aria-haspopup]):not([class*="select" i])').forEach(n => n.remove());
      text = (clone.textContent || '').replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
    } else {
      text = (innerTrigger.textContent || '').replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
    }
    text = text.replace(/\b(chevron-down|chevron-up|arrow-down|keyboard_arrow_down|expand_more)\b/gi, '').trim();
    if (text && text.length < 80 && !isPlaceholderOption(text)) return text;

    // 5. Fallback to raw value property
    const val = innerTrigger.value !== undefined ? String(innerTrigger.value).trim() : (el.value !== undefined ? String(el.value).trim() : '');
    return isPlaceholderOption(val) ? '' : val;
  }

  function readControlValue(el) {
    if (!el) return '';
    if (el.tagName === 'SELECT') {
      const rawVal = el.options[el.selectedIndex]?.text?.trim() || el.value?.trim() || '';
      return cleanMeasurementValue(rawVal);
    }
    if (
      el.getAttribute?.('role') === 'combobox' ||
      el.getAttribute?.('aria-haspopup') ||
      el.classList?.contains('custom-dropdown-trigger') ||
      el.classList?.contains('MuiSelect-select') ||
      el.classList?.contains('MuiSelect-root') ||
      el.querySelector?.('[role="combobox"], [aria-haspopup], [class*="select" i]') ||
      el.readOnly
    ) {
      return cleanMeasurementValue(readCustomDropdownValue(el));
    }
    const val = el.value !== undefined ? String(el.value).trim() : (el.textContent?.trim() || '');
    return cleanMeasurementValue(val);
  }

  // ── Form capture ───────────────────────────────────────────────────────────
  function captureCurrentForm(scope = document) {
    const { detected, ambiguous } = detectAllFields(scope);
    const fields = {};
    const captured = [];
    const missing = [];
    const emptyFields = [];

    for (const key of Object.keys(GLOBAL_FIELD_ALIASES)) {
      if (!detected[key]) {
        fields[key] = '';
        missing.push(key);
        continue;
      }
      const el = detected[key];
      let value = '';

      if (el.tagName === 'SELECT') {
        const rawVal = el.options[el.selectedIndex]?.text?.trim() || '';
        value = isPlaceholderOption(rawVal) ? '' : rawVal;
      } else if (CUSTOM_DROPDOWN_KEYS.has(key) || el.getAttribute('role') === 'combobox' || el.getAttribute('aria-haspopup')) {
        value = readCustomDropdownValue(el);
      } else {
        const rawVal = el.value?.trim() || '';
        value = isPlaceholderOption(rawVal) ? '' : rawVal;
      }

      fields[key] = value.replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
      if (fields[key] !== '') captured.push(key);
      else emptyFields.push(key);
    }

    // Size rows
    const liveSizes = extractLiveSizeRows(scope);

    // Preserve valid saved measurements if rows have not yet loaded or unmounted
    const existingSizes = Array.isArray(draftData?.sizes) ? draftData.sizes : [];
    const mergedSizes = liveSizes.map(ls => {
      const normLs = normalizeSizeLabel(ls.size || ls.sizeLabel);
      const existing = existingSizes.find(es => normalizeSizeLabel(es.size || es.sizeLabel) === normLs);
      if (existing) {
        for (const k of ['inventory', 'meeshoPrice', 'returnDiscount', 'mrp', 'skuId', 'chestSize', 'bustSize', 'lengthSize', 'hipSize', 'shoulderSize', 'waistSize', 'weightKg', 'kidsWeightKg']) {
          if (!ls[k] && existing[k]) {
            ls[k] = existing[k];
          }
        }
      }
      if (!ls.chestSize && ls.bustSize) ls.chestSize = ls.bustSize;
      if (!ls.bustSize && ls.chestSize) ls.bustSize = ls.chestSize;
      return ls;
    });

    for (const es of existingSizes) {
      const normEs = normalizeSizeLabel(es.size || es.sizeLabel);
      if (!mergedSizes.some(ms => normalizeSizeLabel(ms.size || ms.sizeLabel) === normEs)) {
        mergedSizes.push(es);
      }
    }

    const sizes = mergedSizes;
    if (!draftData) draftData = {};
    draftData.sizes = sizes;
    draftData.fields = fields;
    Object.assign(draftData, fields);

    return {
      fields,
      sizes,
      ambiguous: Object.keys(ambiguous),
      missing,
      capturedCount: captured.length,
      sizeRowCount: sizes.length,
    };
  }

  // ── Size-row detection ─────────────────────────────────────────────────────
  // Supports native <table>/<tr>/<td>, div-based role="row"/role="cell" grids, and single-size catalog layouts.
  function extractRowSizeLabel(row, cells) {
    // Priority A: Header-indexed Size column
    if (row && cells && cells.length > 0) {
      const table = row.closest ? (row.closest('table') || row.closest('[role="table"], [role="grid"]')) : null;
      if (table) {
        const headerRow = table.querySelector('thead tr') ||
          table.querySelector('tr:first-child') ||
          table.querySelector('[role="row"][class*="header"]') ||
          table.querySelector('[role="row"]:first-child');
        if (headerRow && headerRow !== row) {
          const headerCells = Array.from(headerRow.querySelectorAll('th, td, [role="columnheader"], [role="cell"]'));
          const sizeIdx = headerCells.findIndex(th => {
            const h = normalizeLabel(th.textContent);
            return h === 'size' || h.startsWith('size ') || h.endsWith(' size') || (h.includes('size') && !/bust|length|hip|shoulder|waist|chest|inventory|weight/i.test(h));
          });
          if (sizeIdx >= 0 && cells[sizeIdx]) {
            const clone = cells[sizeIdx].cloneNode(true);
            clone.querySelectorAll('input, select, textarea, button').forEach(e => e.remove());
            const clean = sanitizeSizeText(clone.textContent);
            if (clean && clean.length <= 80 && !isInvalidSizeLabel(clean)) {
              return clean;
            }
          }
        }
      }
    }

    // Priority B: Scan cells
    if (cells && cells.length > 0) {
      for (const cell of cells) {
        // Clone cell and remove inputs, checkboxes, buttons to isolate size label text
        const clone = cell.cloneNode(true);
        clone.querySelectorAll('input, select, textarea, button').forEach(e => e.remove());
        const clean = sanitizeSizeText(clone.textContent);
        if (!clean || clean.length > 80) continue;
        if (/^\d$/.test(clean)) continue; // skip pure 1-digit row index numbers (e.g. 1, 2, 3), but keep 28, 30, 32, etc.
        if (isInvalidSizeLabel(clean)) continue;
        return clean;
      }
    }

    if (row) {
      // Fallback: search leaf text elements in the row
      const candidates = Array.from(row.querySelectorAll('span, label, p, div, strong, b, td, th'));
      for (const el of candidates) {
        if (el.querySelector('span, label, p, div, strong, b')) continue; // prefer leaf node
        if (el.closest('button, input, select, textarea')) continue;
        const clean = sanitizeSizeText(el.textContent);
        if (!clean || clean.length > 80) continue;
        if (/^\d$/.test(clean)) continue;
        if (isInvalidSizeLabel(clean)) continue;
        return clean;
      }
    }

    return '';
  }

  const findCellSizeLabel = (cells) => extractRowSizeLabel(null, cells);

  function findRowControls(row) {
    if (!row) {
      return {
        checkbox: null,
        inventoryEl: null,
        bustSizeEl: null,
        lengthSizeEl: null,
        hipSizeEl: null,
        shoulderSizeEl: null,
        waistSizeEl: null,
        weightEl: null,
        weightKgEl: null,
        fields: {},
        inputs: [],
      };
    }

    const checkbox = row.querySelector ? row.querySelector('input[type="checkbox"], [role="checkbox"]') : null;
    const candidateElements = row.querySelectorAll ? Array.from(row.querySelectorAll(
      'input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]):not([type="submit"]):not([type="button"]), select, [role="combobox"], [aria-haspopup], [class*="custom-dropdown-trigger"], [class*="MuiSelect-select"], [class*="select" i], button[aria-haspopup], button[class*="select" i]'
    )).filter(el => {
      const btn = el.closest('button');
      if (!btn) return true;
      if (
        btn.getAttribute('role') === 'combobox' ||
        btn.getAttribute('aria-haspopup') ||
        btn.classList.contains('custom-dropdown-trigger') ||
        btn.classList.contains('MuiSelect-select') ||
        /select|dropdown/i.test(btn.className)
      ) {
        return true;
      }
      return false;
    }) : [];

    const fields = {
      inventory: null,
      meeshoPrice: null,
      returnDiscount: null,
      mrp: null,
      skuId: null,
      chestSize: null,
      bustSize: null,
      lengthSize: null,
      hipSize: null,
      shoulderSize: null,
      waistSize: null,
      weightKg: null,
    };

    // Strategy A: Table / grid header column index check
    const table = row.closest ? (row.closest('table') || row.closest('[role="table"], [role="grid"]')) : null;
    if (table) {
      const roleHeaderRow = Array.from(table.querySelectorAll('[role="row"]')).find(r => r.querySelector('[role="columnheader"]'));
      const headerRow = table.querySelector('thead tr') ||
        table.querySelector('tr:first-child') ||
        roleHeaderRow ||
        table.querySelector('[role="row"][class*="header"]') ||
        table.querySelector('[role="row"]:first-child');
      if (headerRow && headerRow !== row) {
        const cells = Array.from(row.querySelectorAll('td, th, [role="cell"], [role="gridcell"]'));
        const headerCells = Array.from(headerRow.querySelectorAll('th, td, [role="columnheader"], [role="cell"]'));

        headerCells.forEach((th, idx) => {
          const hNorm = normalizeLabel(th.textContent);
          let matchedKey = null;

          for (const [key, aliases] of Object.entries(SIZE_FIELD_ALIASES)) {
            const canonicalKey = (key === 'kidsWeightKg') ? 'weightKg' : key;
            if (aliases.some(alias => hNorm === alias || hNorm.includes(alias))) {
              matchedKey = canonicalKey;
              break;
            }
          }

          if (matchedKey && !fields[matchedKey] && cells[idx]) {
            const cellControl =
              (cells[idx].matches?.('input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]):not([type="submit"]):not([type="button"]), select, [role="combobox"], [aria-haspopup]') ? cells[idx] : null) ||
              cells[idx].querySelector('button[aria-haspopup="listbox"], [aria-haspopup="listbox"], [role="combobox"], [aria-haspopup], input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]):not([type="submit"]):not([type="button"]), select') ||
              cells[idx].querySelector('[class*="custom-dropdown-trigger"], [class*="MuiSelect-select"], [class*="select" i]') ||
              cells[idx];
            if (cellControl) {
              fields[matchedKey] = cellControl;
            }
          }
        });
      }
    }

    // Strategy B: Direct control attributes (aria-label, placeholder, name, id, associated label)
    for (const el of candidateElements) {
      const parentCell = el.closest ? el.closest('td, th, [role="cell"], [role="gridcell"], [class*="cell" i]') : null;
      const rawLbl = el.getAttribute('aria-label') ||
        el.getAttribute('placeholder') ||
        el.getAttribute('name') ||
        el.id ||
        getLabel(el) ||
        (parentCell ? (parentCell.getAttribute?.('aria-label') || parentCell.getAttribute?.('data-field') || '') : '') || '';
      const norm = normalizeLabel(rawLbl);

      for (const [key, aliases] of Object.entries(SIZE_FIELD_ALIASES)) {
        const canonicalKey = (key === 'kidsWeightKg') ? 'weightKg' : key;
        if (!fields[canonicalKey] && aliases.some(alias => norm === alias || norm.includes(alias))) {
          fields[canonicalKey] = el;
          break;
        }
      }
    }

    // Strategy C: Positional fallback for inventory and weight if still unassigned
    // Skip Strategy C on New UI tables (e.g. Price & Stock table has Meesho Price/MRP/SKU which must NOT be mistaken for weightKg)
    const isNewUiSizeTable = !!(
      (table && /price and stock|size chart/i.test(table.getAttribute('aria-label') || '')) ||
      (row.querySelector && row.querySelector('[aria-label*="for size " i]'))
    );
    if (!isNewUiSizeTable) {
      const unassigned = candidateElements.filter(el => !Object.values(fields).includes(el));
      if (!fields.inventory && unassigned.length >= 1) {
        fields.inventory = unassigned.shift();
      }
      if (!fields.weightKg && unassigned.length >= 1) {
        fields.weightKg = unassigned.shift();
      }
    }

    const effChest = fields.chestSize || fields.bustSize;
    const effBust = fields.bustSize || fields.chestSize;

    return {
      checkbox,
      inventoryEl: fields.inventory,
      chestSizeEl: effChest,
      bustSizeEl: effBust,
      lengthSizeEl: fields.lengthSize,
      hipSizeEl: fields.hipSize,
      shoulderSizeEl: fields.shoulderSize,
      waistSizeEl: fields.waistSize,
      weightEl: fields.weightKg,
      weightKgEl: fields.weightKg,
      fields: {
        ...fields,
        chestSize: fields.chestSize || effChest,
        bustSize: fields.bustSize || effBust,
      },
      inputs: candidateElements,
    };
  }
  const findRowInputs = findRowControls; // Alias for backward compatibility

  function detectSelectedSizes(scope = document) {
    const root = (scope && scope.querySelectorAll) ? scope : document;
    const activePillSelectors = [
      '.size-pill.active', '.size-pill.selected', '.size-pill[aria-selected="true"]',
      '.size-chip.active', '.size-chip.selected', '.size-chip[aria-selected="true"]',
      '[class*="size-pill"][class*="active"]', '[class*="size-chip"][class*="selected"]',
      '[class*="size-pill"][class*="selected"]', '[class*="size-chip"][class*="active"]',
      '[class*="sizePill"][class*="active"]', '[class*="sizeChip"][class*="selected"]',
      'button[class*="size" i][aria-selected="true"]',
      'button[class*="size" i][aria-pressed="true"]',
      'button[class*="size" i][class*="active" i]',
      'button[class*="size" i][class*="selected" i]',
      'button[class*="size" i][data-selected="true"]',
      '[role="radio"][aria-checked="true"][class*="size" i]',
      '[role="checkbox"][aria-checked="true"][class*="size" i]',
      '[role="button"][aria-pressed="true"][class*="size" i]',
      'input[name*="size" i]:checked + label',
      'input[id*="size" i]:checked + label',
      '[data-testid*="selected-size"]',
      '.selected-size',
      '[class*="size-tag"]', '[class*="sizeTag"]',
    ];

    const chosenMap = new Map(); // norm -> { label, sourceEl }

    // 1. Scan pills, chips, buttons, radio/checkbox labels
    for (const sel of activePillSelectors) {
      try {
        const els = Array.from(root.querySelectorAll(sel));
        for (const el of els) {
          const txt = sanitizeSizeText(el.textContent || '');
          if (txt && !isInvalidSizeLabel(txt)) {
            const norm = normalizeSizeLabel(txt);
            if (norm && !chosenMap.has(norm)) {
              chosenMap.set(norm, { label: txt, sourceEl: el });
            }
          }
        }
      } catch (_) { }
    }

    // 2. Scan native checked checkboxes for sizes (outside table rows)
    const checkboxSels = [
      'input[type="checkbox"][name*="size" i]:checked',
      'input[type="checkbox"][id*="size" i]:checked',
      'input[type="checkbox"][data-testid*="size" i]:checked',
      '[class*="size" i] input[type="checkbox"]:checked',
      '[id*="size" i] input[type="checkbox"]:checked',
    ];
    for (const sel of checkboxSels) {
      try {
        const cbs = Array.from(root.querySelectorAll(sel));
        for (const cb of cbs) {
          if (cb.closest('tr, [role="row"]')) continue; // Handled by table row detector
          let labelCandidate = '';
          if (cb.value && cb.value !== 'on' && cb.value !== '1' && cb.value !== 'true') {
            labelCandidate = cb.value;
          }
          if (!labelCandidate && cb.labels && cb.labels[0]) {
            labelCandidate = cb.labels[0].textContent;
          }
          if (!labelCandidate && cb.id) {
            const lbl = root.querySelector(`label[for="${cb.id}"]`) || document.querySelector(`label[for="${cb.id}"]`);
            if (lbl) labelCandidate = lbl.textContent;
          }
          if (!labelCandidate) {
            const parentLbl = cb.closest('label');
            if (parentLbl) {
              const clone = parentLbl.cloneNode(true);
              clone.querySelectorAll('input').forEach(i => i.remove());
              labelCandidate = clone.textContent;
            }
          }
          if (!labelCandidate && cb.nextElementSibling && /span|label|p|div/i.test(cb.nextElementSibling.tagName)) {
            labelCandidate = cb.nextElementSibling.textContent;
          }
          const txt = sanitizeSizeText(labelCandidate || '');
          if (txt && !isInvalidSizeLabel(txt)) {
            const norm = normalizeSizeLabel(txt);
            if (norm && !chosenMap.has(norm)) {
              chosenMap.set(norm, { label: txt, sourceEl: cb });
            }
          }
        }
      } catch (_) { }
    }

    // 3. Scan native select dropdowns
    try {
      const sizeSelects = Array.from(root.querySelectorAll('select[name*="size" i], select[id*="size" i], select[aria-label*="size" i]'));
      for (const sel of sizeSelects) {
        if (sel.multiple) {
          for (const opt of sel.options) {
            if (opt.selected && !isPlaceholderOption(opt.text)) {
              const txt = sanitizeSizeText(opt.text);
              if (txt && !isInvalidSizeLabel(txt)) {
                const norm = normalizeSizeLabel(txt);
                if (norm && !chosenMap.has(norm)) {
                  chosenMap.set(norm, { label: txt, sourceEl: opt });
                }
              }
            }
          }
        } else if (sel.selectedIndex >= 0) {
          const opt = sel.options[sel.selectedIndex];
          if (opt && !isPlaceholderOption(opt.text)) {
            const txt = sanitizeSizeText(opt.text);
            if (txt && !isInvalidSizeLabel(txt)) {
              const norm = normalizeSizeLabel(txt);
              if (norm && !chosenMap.has(norm)) {
                chosenMap.set(norm, { label: txt, sourceEl: opt });
              }
            }
          }
        }
      }
    } catch (_) { }

    // 4. Scan custom combobox trigger or Size control for Size
    if (chosenMap.size === 0) {
      try {
        const sizeControl = findSizeControl(null, root);
        if (sizeControl) {
          if (sizeControl.tagName === 'SELECT') {
            if (sizeControl.selectedIndex >= 0) {
              const opt = sizeControl.options[sizeControl.selectedIndex];
              if (opt && !isPlaceholderOption(opt.text)) {
                const txt = sanitizeSizeText(opt.text);
                if (txt && !isInvalidSizeLabel(txt)) {
                  const norm = normalizeSizeLabel(txt);
                  if (norm) chosenMap.set(norm, { label: txt, sourceEl: opt });
                }
              }
            }
          } else {
            // Combobox, custom dropdown trigger, or text container
            // Check for multi-value chips/tags inside the control (React-Select / Meesho)
            const multiValueEls = Array.from(sizeControl.querySelectorAll('[class*="multi-value"], [class*="multiValue"], [class*="tag"], [class*="chip"], [class*="pill"]'));
            if (multiValueEls.length > 0) {
              for (const mve of multiValueEls) {
                const txt = sanitizeSizeText(mve.textContent || '');
                if (txt && !isPlaceholderOption(txt) && !isInvalidSizeLabel(txt)) {
                  const norm = normalizeSizeLabel(txt);
                  if (norm && !chosenMap.has(norm)) {
                    chosenMap.set(norm, { label: txt, sourceEl: mve });
                  }
                }
              }
            } else {
              const valEl = sizeControl.querySelector('[class*="value"], [class*="selected"], [class*="single-value"]') || sizeControl;
              const raw = valEl.textContent !== undefined ? valEl.textContent : (sizeControl.value || '');
              const isCombo = /top\s+.*bottom\s+/i.test(raw) || KNOWN_MEESHO_SIZES.has(normalizeSizeLabel(raw));
              if (!isCombo && raw.includes(',')) {
                // Comma-separated list of selected sizes (e.g. "S, M, L")
                const parts = raw.split(',');
                for (const p of parts) {
                  const txt = sanitizeSizeText(p);
                  if (txt && !isPlaceholderOption(txt) && !isInvalidSizeLabel(txt)) {
                    const norm = normalizeSizeLabel(txt);
                    if (norm && !chosenMap.has(norm)) {
                      chosenMap.set(norm, { label: txt, sourceEl: sizeControl });
                    }
                  }
                }
              } else {
                const txt = sanitizeSizeText(raw);
                if (txt && !isPlaceholderOption(txt) && !isInvalidSizeLabel(txt)) {
                  const norm = normalizeSizeLabel(txt);
                  if (norm) {
                    chosenMap.set(norm, { label: txt, sourceEl: sizeControl });
                  }
                }
              }
            }
          }
        }
      } catch (_) { }
    }

    if (chosenMap.size === 0) return null;

    // Scan for standalone measurement fields outside table rows
    const allControls = Array.from(root.querySelectorAll(
      'input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="checkbox"]), select, [role="combobox"], [aria-haspopup="listbox"], [class*="custom-dropdown-trigger"]'
    ));

    const fields = {
      inventory: null,
      bustSize: null,
      lengthSize: null,
      hipSize: null,
      shoulderSize: null,
      waistSize: null,
      weightKg: null,
    };

    for (const ctrl of allControls) {
      if (ctrl.closest('tr, [role="row"]')) continue;
      const rawLbl = getLabel(ctrl) || ctrl.getAttribute('aria-label') || ctrl.getAttribute('placeholder') || ctrl.getAttribute('name') || ctrl.id || '';
      const norm = normalizeLabel(rawLbl);

      for (const [key, aliases] of Object.entries(SIZE_FIELD_ALIASES)) {
        const canonicalKey = (key === 'kidsWeightKg') ? 'weightKg' : key;
        if (!fields[canonicalKey] && aliases.some(alias => norm === alias || norm.includes(alias))) {
          fields[canonicalKey] = ctrl;
          break;
        }
      }
    }

    const results = [];
    const invList = Array.from(root.querySelectorAll('input#inventory, input[name*="inventory" i], input[placeholder*="inventory" i]'));
    let invIdx = 0;
    for (const [, { label, sourceEl }] of chosenMap.entries()) {
      const invEl = (invList.length === chosenMap.size) ? invList[invIdx] : fields.inventory;
      results.push({
        rowEl: null,
        checkboxEl: (sourceEl && sourceEl.tagName === 'INPUT' && sourceEl.type === 'checkbox') ? sourceEl : null,
        sizeLabel: label,
        inventoryEl: invEl,
        chestSizeEl: fields.chestSize || fields.bustSize,
        bustSizeEl: fields.bustSize || fields.chestSize,
        lengthSizeEl: fields.lengthSize,
        hipSizeEl: fields.hipSize,
        shoulderSizeEl: fields.shoulderSize,
        waistSizeEl: fields.waistSize,
        weightEl: fields.weightKg,
        weightKgEl: fields.weightKg,
        fields: {
          ...fields,
          inventory: invEl,
          chestSize: fields.chestSize || fields.bustSize,
          bustSize: fields.bustSize || fields.chestSize,
        },
        isSingleSizeLayout: chosenMap.size === 1,
      });
      invIdx++;
    }

    return results;
  }

  const detectSingleSelectedSize = detectSelectedSizes; // Alias for backward compatibility

  function findColumnHeaderForControl(ctrl) {
    if (!ctrl || !ctrl.getBoundingClientRect) return null;
    const ctrlRect = ctrl.getBoundingClientRect();
    const ctrlCenterX = ctrlRect.left + (ctrlRect.width ? ctrlRect.width / 2 : 0);

    const headers = Array.from(document.querySelectorAll(
      'th, [role="columnheader"], thead th, thead td, [class*="header" i], [class*="Header" i], [class*="col" i], [class*="Col" i], [class*="cell" i], [class*="Cell" i], p, span, div, label'
    )).filter(h => {
      if (!h.textContent?.trim()) return false;
      if (h.children && h.children.length > 3) return false;
      const hr = h.getBoundingClientRect ? h.getBoundingClientRect() : { top: 99999 };
      if (!(hr.top < ctrlRect.top && (ctrlRect.top - hr.top) < 600)) return false;
      const hNorm = normalizeLabel(h.textContent || '');
      for (const [key, aliases] of Object.entries(SIZE_FIELD_ALIASES)) {
        if (aliases.some(alias => hNorm === alias || hNorm.includes(alias))) {
          return true;
        }
      }
      return false;
    });

    let bestKey = null;
    let minXDist = 140;

    for (const h of headers) {
      const hNorm = normalizeLabel(h.textContent || '');
      let matchedKey = null;
      for (const [key, aliases] of Object.entries(SIZE_FIELD_ALIASES)) {
        const canonicalKey = (key === 'kidsWeightKg') ? 'weightKg' : key;
        if (aliases.some(alias => hNorm === alias || hNorm.includes(alias))) {
          matchedKey = canonicalKey;
          break;
        }
      }
      if (!matchedKey) continue;

      const hr = h.getBoundingClientRect();
      const headerCenterX = hr.left + (hr.width ? hr.width / 2 : 0);
      const xDist = Math.abs(ctrlCenterX - headerCenterX);

      if (xDist < minXDist) {
        minXDist = xDist;
        bestKey = matchedKey;
      }
    }

    return bestKey;
  }

  function detectSizeRows(scope = document) {
    const root = (scope && scope.querySelectorAll) ? scope : document;
    const rows = [];

    // Strategy A: native table rows
    const tableRows = Array.from(root.querySelectorAll('tr'));
    for (const row of tableRows) {
      if (row.closest('thead')) continue;
      const ths = row.querySelectorAll('th');
      const tds = row.querySelectorAll('td');
      if (ths.length > 0 && tds.length === 0) continue; // Pure header row

      const cells = Array.from(row.querySelectorAll('td, th'));
      if (cells.length < 2) continue;

      const sizeLabel = extractRowSizeLabel(row, cells);
      if (!sizeLabel || isInvalidSizeLabel(sizeLabel)) continue;

      const rowControls = findRowControls(row);
      // Accept row if it has inputs OR a checkbox (which React may require clicking before inputs mount)
      if (rowControls.inputs.length > 0 || rowControls.checkbox) {
        rows.push({
          rowEl: row,
          checkboxEl: rowControls.checkbox,
          sizeLabel,
          inventoryEl: rowControls.inventoryEl,
          chestSizeEl: rowControls.chestSizeEl,
          bustSizeEl: rowControls.bustSizeEl,
          lengthSizeEl: rowControls.lengthSizeEl,
          hipSizeEl: rowControls.hipSizeEl,
          shoulderSizeEl: rowControls.shoulderSizeEl,
          waistSizeEl: rowControls.waistSizeEl,
          weightEl: rowControls.weightEl,
          weightKgEl: rowControls.weightKgEl,
          fields: rowControls.fields,
          isSingleSizeLayout: false,
        });
      }
    }

    const isNewUi = detectMeeshoUIVersion(root) === 'new';
    if (rows.length > 0 && !isNewUi) return rows;

    // Strategy B: role="row" / role="gridrow" div-based grids (MUI / Meesho React / New UI Size Chart)
    const seenRowEls = new Set(rows.map(r => r.rowEl));
    const gridRows = Array.from(root.querySelectorAll('[role="row"], [role="gridrow"]'));
    for (const row of gridRows) {
      if (seenRowEls.has(row)) continue;
      if (/header/i.test(row.className) || row.getAttribute('role') === 'columnheader') continue;
      const cells = Array.from(row.querySelectorAll('[role="cell"], [role="gridcell"]'));
      if (cells.length < 2) continue;

      const sizeLabel = extractRowSizeLabel(row, cells);
      if (!sizeLabel || isInvalidSizeLabel(sizeLabel)) continue;

      const rowControls = findRowControls(row);
      if (rowControls.inputs.length > 0 || rowControls.checkbox) {
        rows.push({
          rowEl: row,
          checkboxEl: rowControls.checkbox,
          sizeLabel,
          inventoryEl: rowControls.inventoryEl,
          chestSizeEl: rowControls.chestSizeEl,
          bustSizeEl: rowControls.bustSizeEl,
          lengthSizeEl: rowControls.lengthSizeEl,
          hipSizeEl: rowControls.hipSizeEl,
          shoulderSizeEl: rowControls.shoulderSizeEl,
          waistSizeEl: rowControls.waistSizeEl,
          weightEl: rowControls.weightEl,
          weightKgEl: rowControls.weightKgEl,
          fields: rowControls.fields,
          isSingleSizeLayout: false,
        });
      }
    }

    if (rows.length > 0) return rows;

    // On the New Meesho UI, size rows ONLY live in Tab 2 <table> / [role="table"] elements (Strategy A/B).
    // Never fall through to Strategy B2/C/D, which can misidentify Tab 1's Net Weight input or page breadcrumbs.
    if (isNewUi) return rows;

    // Strategy B2: Div-based size grid rows (Meesho React custom grid)
    const invInputs = Array.from(root.querySelectorAll(
      'input#inventory, input[name*="inventory" i], input[placeholder*="inventory" i], input[aria-label*="inventory" i], ' +
      'input#qty, input[name*="qty" i], input[placeholder*="qty" i], input[aria-label*="qty" i], ' +
      'input[name*="quantity" i], input[placeholder*="quantity" i], input[aria-label*="quantity" i], ' +
      'input[name*="stock" i], input[placeholder*="stock" i]'
    )).filter(el => {
      const r = el.getBoundingClientRect ? el.getBoundingClientRect() : { width: 1, height: 1 };
      return (r.width > 0 && r.height > 0) || el.offsetParent !== null || !el.disabled;
    });

    if (invInputs.length > 0) {
      const sizeLabels = Array.from(root.querySelectorAll('p, div, span, h6, h5')).filter(el => {
        if (el.children.length > 0) return false;
        const txt = sanitizeSizeText(el.textContent || '');
        if (!txt || isInvalidSizeLabel(txt)) return false;
        if (el.closest?.('.MuiModal-root, .MuiPopover-root')) return false;
        const norm = normalizeSizeLabel(txt);
        return KNOWN_MEESHO_SIZES.has(norm);
      });

      const gridLabels = sizeLabels.filter(el => {
        return !!el.closest?.('[class*="grid" i], [class*="table" i], [class*="container" i], [class*="box" i], [class*="row" i], [class*="MuiBox" i], form, section, main');
      });

      let fallbackLabels = [];
      const sizeCtrl = findSizeControl(null, root);
      if (sizeCtrl) {
        const raw = sizeCtrl.value || sizeCtrl.textContent || '';
        if (raw.includes(',')) {
          fallbackLabels = raw.split(',').map(s => sanitizeSizeText(s)).filter(s => s && !isInvalidSizeLabel(s));
        }
      }

      const effectiveLabels = (gridLabels.length === invInputs.length && gridLabels.length > 0)
        ? gridLabels.map(el => sanitizeSizeText(el.textContent))
        : (fallbackLabels.length === invInputs.length && fallbackLabels.length > 0)
          ? fallbackLabels
          : gridLabels.map(el => sanitizeSizeText(el.textContent));

      if (effectiveLabels.length === invInputs.length && effectiveLabels.length > 0) {
        for (let i = 0; i < invInputs.length; i++) {
          const inv = invInputs[i];
          const invRect = inv.getBoundingClientRect ? inv.getBoundingClientRect() : { top: 0 };

          // Match size label by vertical position, falling back to ordered index
          let lbl = effectiveLabels[i];
          const posLabel = gridLabels.find(l => {
            const lr = l.getBoundingClientRect ? l.getBoundingClientRect() : { top: 99999 };
            return Math.abs(lr.top - invRect.top) < 25;
          });
          if (posLabel) {
            lbl = sanitizeSizeText(posLabel.textContent);
          }

          // Group all horizontal row inputs and custom dropdown controls by vertical Y-coordinate
          const rowInputs = Array.from(root.querySelectorAll(
            'input:not([type="hidden"]):not([type="submit"]):not([type="button"]), select, [role="combobox"], [aria-haspopup], [class*="custom-dropdown-trigger"], [class*="MuiSelect-select"], [class*="select" i], button[aria-haspopup], button[class*="select" i]'
          )).filter(inp => {
            if (inp === inv) return true;
            const r = inp.getBoundingClientRect ? inp.getBoundingClientRect() : { top: 0 };
            return Math.abs(r.top - invRect.top) < 25;
          });

          let rowContainer = inv.closest?.('[class*="row" i], [class*="MuiBox" i], [class*="container" i]') || inv.parentElement;
          for (let d = 0; d < 4 && rowContainer && rowContainer !== document.body; d++) {
            const inputs = Array.from(rowContainer.querySelectorAll?.('input, select, [role="combobox"], [aria-haspopup]') || []);
            if (inputs.length >= 2 && inputs.includes(inv)) break;
            rowContainer = rowContainer.parentElement;
          }

          const rowControls = findRowControls(rowContainer || inv.parentElement);
          const fields = { ...rowControls.fields, inventory: inv };

          for (const inp of rowInputs) {
            const raw = (inp.id || inp.name || inp.getAttribute('aria-label') || inp.getAttribute('placeholder') || getLabel(inp) || '').toLowerCase();
            const norm = normalizeLabel(raw);
            let matched = false;
            for (const [key, aliases] of Object.entries(SIZE_FIELD_ALIASES)) {
              const canonicalKey = (key === 'kidsWeightKg') ? 'weightKg' : key;
              if (!fields[canonicalKey] && aliases.some(alias => norm === alias || norm.includes(alias))) {
                fields[canonicalKey] = inp;
                matched = true;
                break;
              }
            }

            // Fallback: If not matched by label/id/name, match to column header above by X-coordinate
            if (!matched && inp !== inv) {
              const colKey = findColumnHeaderForControl(inp);
              if (colKey && !fields[colKey]) {
                fields[colKey] = inp;
              }
            }
          }

          const effChest = fields.chestSize || rowControls.chestSizeEl || fields.bustSize || rowControls.bustSizeEl || null;
          const effBust = fields.bustSize || rowControls.bustSizeEl || fields.chestSize || rowControls.chestSizeEl || null;

          rows.push({
            rowEl: rowContainer,
            checkboxEl: rowContainer?.querySelector?.('input[type="checkbox"], [role="checkbox"]') || null,
            sizeLabel: lbl,
            inventoryEl: inv,
            chestSizeEl: effChest,
            bustSizeEl: effBust,
            lengthSizeEl: fields.lengthSize || rowControls.lengthSizeEl || null,
            hipSizeEl: fields.hipSize || rowControls.hipSizeEl || null,
            shoulderSizeEl: fields.shoulderSize || rowControls.shoulderSizeEl || null,
            waistSizeEl: fields.waistSize || rowControls.waistSizeEl || null,
            weightEl: fields.weightKg || rowControls.weightEl || null,
            weightKgEl: fields.weightKg || rowControls.weightKgEl || null,
            fields: {
              ...rowControls.fields,
              ...fields,
              chestSize: effChest,
              bustSize: effBust,
            },
            isSingleSizeLayout: false,
          });
        }
        if (rows.length > 0) return rows;
      }
    }

    // Strategy C: Single Selected Size Layout (seller selects one size at a time)
    const singleSizeRows = detectSingleSelectedSize(root);
    if (singleSizeRows && singleSizeRows.length > 0) return singleSizeRows;

    // Strategy D: generic container heuristic — look for inputs near a size label text
    const allInputs = Array.from(root.querySelectorAll('input[type="number"], input[type="text"]'))
      .filter(el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; });

    const containerMap = new Map();
    for (const inp of allInputs) {
      const container = inp.parentElement?.parentElement || inp.parentElement;
      if (!container) continue;
      const lbl = normalizeLabel(getLabel(inp));
      if (lbl.includes('net weight')) continue;
      if (lbl.includes('inventory') || lbl.includes('weight') || lbl.includes('qty')) {
        if (!containerMap.has(container)) containerMap.set(container, { inputs: [], sizeText: '', container });
        containerMap.get(container).inputs.push(inp);

        const parent = container.parentElement;
        if (parent) {
          for (const sibling of parent.children) {
            const txt = sanitizeSizeText(sibling.textContent || '');
            if (txt && txt.length <= 30 && !isInvalidSizeLabel(txt)) {
              containerMap.get(container).sizeText = txt;
              break;
            }
          }
        }
      }
    }

    for (const [, { inputs, sizeText, container }] of containerMap.entries()) {
      if (!sizeText || isInvalidSizeLabel(sizeText)) continue;
      const rowControls = findRowControls(container);
      const checkbox = container?.querySelector('input[type="checkbox"], [role="checkbox"]') || null;
      if (rowControls.inputs.length > 0 || checkbox) {
        rows.push({
          rowEl: container,
          checkboxEl: checkbox,
          sizeLabel: sizeText,
          inventoryEl: rowControls.inventoryEl,
          chestSizeEl: rowControls.chestSizeEl,
          bustSizeEl: rowControls.bustSizeEl,
          lengthSizeEl: rowControls.lengthSizeEl,
          hipSizeEl: rowControls.hipSizeEl,
          shoulderSizeEl: rowControls.shoulderSizeEl,
          waistSizeEl: rowControls.waistSizeEl,
          weightEl: rowControls.weightEl,
          weightKgEl: rowControls.weightKgEl,
          fields: rowControls.fields,
          isSingleSizeLayout: false,
        });
      }
    }

    return rows;
  }

  // ── Native value setter with React _valueTracker reset ─────────────────────
  function setReactInputValue(el, value) {
    const target = (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT')
      ? el
      : (resolveInputElement(el) || el);

    const valStr = String(value ?? '');

    // Handle contenteditable elements
    if (target.isContentEditable || target.getAttribute?.('contenteditable') === 'true') {
      target.focus?.();
      target.textContent = valStr;
      try {
        target.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, composed: true, cancelable: true, data: valStr, inputType: 'insertText' }));
      } catch (_) {
        target.dispatchEvent(new Event('beforeinput', { bubbles: true, composed: true, cancelable: true }));
      }
      target.dispatchEvent(new Event('input', { bubbles: true, composed: true, cancelable: true }));
      target.dispatchEvent(new Event('change', { bubbles: true, composed: true, cancelable: true }));
      target.blur?.();
      return target;
    }

    if (target.tagName === 'SELECT') {
      target.value = valStr;
      target.dispatchEvent(new Event('change', { bubbles: true, composed: true, cancelable: true }));
      return target;
    }

    const proto = target.tagName === 'TEXTAREA'
      ? (window.HTMLTextAreaElement?.prototype || HTMLTextAreaElement.prototype)
      : target.tagName === 'SELECT'
        ? (window.HTMLSelectElement?.prototype || HTMLSelectElement.prototype)
        : (window.HTMLInputElement?.prototype || HTMLInputElement.prototype);
    const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
    const setter = descriptor?.set;

    target.focus?.();

    // Reset React's internal _valueTracker to prevent React onChange suppression
    if (target._valueTracker) {
      try {
        target._valueTracker.setValue('__mca_reset__' + Date.now());
      } catch (_) { }
    }

    if (setter) {
      setter.call(target, valStr);
    } else {
      target.value = valStr;
    }

    try {
      target.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, composed: true, cancelable: true, data: valStr, inputType: 'insertText' }));
    } catch (_) {
      target.dispatchEvent(new Event('beforeinput', { bubbles: true, composed: true, cancelable: true }));
    }
    target.dispatchEvent(new Event('input', { bubbles: true, composed: true, cancelable: true }));
    target.dispatchEvent(new Event('change', { bubbles: true, composed: true, cancelable: true }));

    // Blur to trigger React validation / blur handlers
    target.blur?.();

    return target;
  }
  const setNativeInputValue = setReactInputValue;

  function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

  function isSubmitButton(el) {
    if (!el) return false;
    if (el.type === 'submit') return true;
    const text = (el.textContent || el.value || '').trim().toLowerCase();
    return /^(submit|publish|send for qc|submit catalog|submit product|save and submit)$/i.test(text);
  }

  // ── Dropdown selection matching helpers ────────────────────────────────────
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

    // 3. Normalized label match
    const normTarget = normalizeLabel(targetStr);
    for (const opt of optionEls) {
      if (isPlaceholderOption(opt.textContent)) continue;
      if (normalizeLabel(opt.textContent) === normTarget) {
        return opt;
      }
    }

    return null;
  }

  function matchOption(targetValue, optionEls) {
    if (!targetValue) return null;
    const norm = targetValue.toLowerCase().trim();
    const normTargetLabel = normalizeLabel(targetValue);

    // 1. Exact text match
    for (const opt of optionEls) {
      if (isPlaceholderOption(opt.textContent)) continue;
      const txt = opt.textContent.trim().toLowerCase();
      if (txt === norm) return opt;
    }

    // 2. Normalized label match
    for (const opt of optionEls) {
      if (isPlaceholderOption(opt.textContent)) continue;
      if (normalizeLabel(opt.textContent) === normTargetLabel) return opt;
    }

    // 3. Word boundary match
    for (const opt of optionEls) {
      if (isPlaceholderOption(opt.textContent)) continue;
      const optNorm = normalizeLabel(opt.textContent);
      const regex = new RegExp(`(^|\\s)${normTargetLabel}(\\s|$)`);
      if (regex.test(optNorm)) return opt;
    }

    // 4. Numeric match (e.g. "38" matches "38 (INCH)", "38 in", or vice versa)
    const targetDigits = (targetValue.match(/\d+(?:\.\d+)?/) || [])[0];
    if (targetDigits) {
      for (const opt of optionEls) {
        if (isPlaceholderOption(opt.textContent)) continue;
        const optDigits = (opt.textContent.match(/\d+(?:\.\d+)?/) || [])[0];
        if (optDigits && optDigits === targetDigits) return opt;
        const valAttr = opt.getAttribute?.('data-value') || opt.getAttribute?.('value') || '';
        const valDigits = (valAttr.match(/\d+(?:\.\d+)?/) || [])[0];
        if (valDigits && valDigits === targetDigits) return opt;
      }
    }

    return null;
  }

  function findFirstValidOption(optionEls) {
    for (const opt of optionEls) {
      if (isSubmitButton(opt)) continue;
      if (opt.disabled || opt.getAttribute('aria-disabled') === 'true') continue;
      const txt = opt.textContent?.trim() || '';
      if (!txt || txt.length === 0) continue;
      if (isPlaceholderOption(txt)) continue;
      return opt;
    }
    return null;
  }

  // ── Scoped Dropdown Menu Detection ─────────────────────────────────────────
  const COMMON_MENU_SELECTORS = [
    '[role="listbox"]',
    '[role="menu"]',
    '.custom-dropdown-menu',
    '[class*="dropdown-menu" i]',
    '[class*="dropdownMenu" i]',
    '[class*="select-menu" i]',
    '[class*="selectMenu" i]',
    '[class*="menu-list" i]',
    '[class*="menuList" i]',
    '[class*="MuiMenu"]',
    '[class*="MuiList"]',
    '[class*="MuiPopover-root"] [role="listbox"]',
    '[class*="MuiPopover-root"] ul',
    '[class*="MuiPaper-root"] [role="listbox"]',
    '[class*="MuiPaper-root"] ul',
    '[class*="MuiAutocomplete-listbox"]',
    '[class*="options-container" i]',
    '[class*="optionsContainer" i]',
    '[class*="options" i]',
    '[class*="Options" i]',
    '[class*="dropdown__menu" i]',
    '[class*="Dropdown__menu" i]',
    '[class*="popover" i]',
    '[class*="Popover" i]',
    '[class*="portal" i]',
    '[class*="overlay" i]',
    '[class*="modal" i]',
    '[class*="dropdown" i]',
    '[class*="-menu"]',
    '[class*="-MenuList"]',
    'ul[role="listbox"]',
    '.select-dropdown',
    '.MuiPopover-root',
    '.MuiModal-root',
  ];

  function findAssociatedMenu(triggerEl, selectors = COMMON_MENU_SELECTORS) {
    if (!triggerEl) return null;

    // 1. Explicit ARIA relationship (aria-controls, aria-owns)
    const ariaControlsId = triggerEl.getAttribute('aria-controls') || triggerEl.getAttribute('aria-owns');
    if (ariaControlsId) {
      const menu = document.getElementById(ariaControlsId);
      if (menu && menu.children.length > 0) return menu;
    }

    // 2. Direct next or previous sibling matching menu selectors
    let sib = triggerEl.nextElementSibling;
    while (sib) {
      for (const sel of selectors) {
        if (sib.matches?.(sel) && sib.children.length > 0) return sib;
        const insideSib = sib.querySelector?.(sel);
        if (insideSib && insideSib.children.length > 0) return insideSib;
      }
      sib = sib.nextElementSibling;
    }

    // 3. Parent container (e.g. form-group, form-row, field wrapper)
    let container = triggerEl.parentElement;
    for (let depth = 0; depth < 4 && container && container !== document.body; depth++) {
      for (const sel of selectors) {
        const candidate = container.querySelector(sel);
        if (candidate && candidate !== triggerEl && !triggerEl.contains(candidate) && candidate.children.length > 0) {
          return candidate;
        }
      }
      container = container.parentElement;
    }

    // 4. Any open/active menu on the page
    const openMenu = document.querySelector('.custom-dropdown-menu.open, [role="listbox"].open, [class*="menu" i].open, [class*="menu" i][class*="Open" i], [role="listbox"][aria-hidden="false"]');
    if (openMenu && openMenu.children.length > 0) {
      return openMenu;
    }

    // 5. Global candidates matching selectors, preferring the one nearest to triggerEl
    const triggerRect = triggerEl.getBoundingClientRect ? triggerEl.getBoundingClientRect() : { top: 0, left: 0 };
    let bestCandidate = null;
    let minDistance = Infinity;

    for (const sel of selectors) {
      const candidates = Array.from(document.querySelectorAll(sel));
      for (const c of candidates) {
        if (c.children.length === 0 || c.contains(triggerEl) || c === triggerEl) continue;
        const r = c.getBoundingClientRect ? c.getBoundingClientRect() : { width: 0, height: 0, top: 0, left: 0 };
        const isVisible = (r.width > 0 && r.height > 0) || c.offsetParent !== null || c.classList.contains('open') || (typeof window !== 'undefined' && window.getComputedStyle?.(c)?.display !== 'none');
        if (isVisible) {
          const dist = Math.hypot(r.top - triggerRect.top, r.left - triggerRect.left);
          if (dist < minDistance) {
            minDistance = dist;
            bestCandidate = c;
          }
        }
      }
      if (bestCandidate) return bestCandidate;
    }

    // Fallback if no visible menu: pick first candidate from selectors that has children
    for (const sel of selectors) {
      const candidates = Array.from(document.querySelectorAll(sel));
      for (const c of candidates) {
        if (c.children.length > 0 && c !== triggerEl && !c.contains(triggerEl)) {
          return c;
        }
      }
    }

    return null;
  }

  // ── Custom dropdown fill ───────────────────────────────────────────────────
  // Returns { success, reason, available?, selectedValue? }
  async function fillCustomDropdown(triggerEl, targetValue, fieldKey = '', timeout = 4000) {
    const innerBtn = (!triggerEl.getAttribute?.('aria-haspopup') && triggerEl.getAttribute?.('role') !== 'combobox')
      ? triggerEl.querySelector?.('button[aria-haspopup="listbox"], [aria-haspopup="listbox"], [role="combobox"], [aria-haspopup]')
      : null;
    const resolvedTrigger = innerBtn || triggerEl;
    const clickableTrigger = resolvedTrigger.closest('[role="combobox"], [aria-haspopup], [class*="select"], [class*="dropdown"], [class*="Select"]') || resolvedTrigger;
    if (isSubmitButton(clickableTrigger) || isSubmitButton(triggerEl)) {
      return { success: false, reason: 'unsupported_control' };
    }

    clickableTrigger.scrollIntoView({ block: 'center' });
    await sleep(80);

    clickableTrigger.focus?.();
    triggerEl.focus?.();

    const isNewUiListboxBtn = clickableTrigger.tagName === 'BUTTON' && clickableTrigger.getAttribute?.('aria-haspopup') === 'listbox';
    if (isNewUiListboxBtn) {
      clickableTrigger.click();
    } else {
      clickableTrigger.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
      clickableTrigger.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true }));
      clickableTrigger.click();

      if (triggerEl !== clickableTrigger) {
        triggerEl.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
        triggerEl.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true }));
        triggerEl.click();
      }
    }
    await sleep(180);

    const start = Date.now();
    let menu = null;
    while (Date.now() - start < timeout) {
      menu = findAssociatedMenu(clickableTrigger);
      if (menu) break;
      await sleep(100);
    }

    if (!menu) {
      clickableTrigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', code: 'ArrowDown', keyCode: 40, bubbles: true }));
      triggerEl.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', code: 'ArrowDown', keyCode: 40, bubbles: true }));

      if (triggerEl.tagName === 'INPUT' && !triggerEl.readOnly && targetValue) {
        setReactInputValue(triggerEl, targetValue);
      }
      await sleep(250);

      menu = findAssociatedMenu(clickableTrigger);
    }

    if (!menu) {
      return { success: false, reason: 'menu_not_found' };
    }

    const getMenuOptionEls = (menuEl) => {
      let els = Array.from(menuEl.querySelectorAll(
        '[role="option"], [role="menuitem"], li, [class*="MuiMenuItem-root"], [class*="MuiListItem-root"], [class*="option" i], [class*="item" i], [class*="Option" i], [class*="Item" i]'
      )).filter(el => {
        if (el.tagName === 'LABEL' || el.tagName === 'INPUT' || el.classList.contains('dropdown-actions')) return false;
        const parentOption = el.parentElement?.closest('[role="option"], [role="menuitem"], li, [class*="option" i]');
        return !parentOption || parentOption === menuEl;
      });
      if (els.length === 0 && menuEl.children.length > 0) {
        els = Array.from(menuEl.children).filter(el => !el.classList.contains('dropdown-actions') && el.tagName !== 'BUTTON');
      }
      return els;
    };

    const matchFromOptions = (els) => {
      if (fieldKey === 'netQuantity') return matchQuantityOption(targetValue, els);
      if (fieldKey === 'hsnCode') {
        let m = (targetValue && targetValue !== 'first') ? matchOption(targetValue, els) : null;
        return m || findFirstValidOption(els);
      }
      return matchOption(targetValue, els);
    };

    let optionEls = getMenuOptionEls(menu);
    let matched = optionEls.length > 0 ? matchFromOptions(optionEls) : null;

    // New UI searchable portal dropdown: if option not found yet (or list is virtualized/filtered),
    // type targetValue into the portal's Search input and re-query options.
    if (!matched && targetValue && targetValue !== 'first') {
      const portalContainer = menu.closest?.('[role="dialog"], [data-radix-popper-content-wrapper], [class*="popover" i], [class*="portal" i], [class*="dropdown" i]') || menu.parentElement;
      const searchInput = (menu.querySelector?.('input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"])')) ||
        (portalContainer?.querySelector?.('input[placeholder*="Search" i], input[aria-label*="Search" i], input[type="search"], input[type="text"], input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"])'));
      if (searchInput && searchInput !== triggerEl) {
        setReactInputValue(searchInput, String(targetValue).trim());
        await sleep(200);
        optionEls = getMenuOptionEls(menu);
        matched = optionEls.length > 0 ? matchFromOptions(optionEls) : null;
      }
    }

    if (optionEls.length === 0) {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      return { success: false, reason: 'no_options_found' };
    }

    if (!matched) {
      const available = optionEls
        .map(o => o.textContent.trim())
        .filter(t => !isPlaceholderOption(t))
        .slice(0, 10);
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      const reason = (fieldKey === 'hsnCode') ? 'no_valid_options' : 'option_not_available';
      return { success: false, reason, available };
    }

    if (isSubmitButton(matched)) {
      return { success: false, reason: 'unsupported_control' };
    }

    const selectedOptionText = matched.textContent.trim();

    matched.scrollIntoView({ block: 'nearest' });
    await sleep(60);
    matched.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    matched.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true }));
    matched.click();
    await sleep(220);

    if (document.body.contains(menu)) {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await sleep(80);
    }

    // Verify: trigger element or wrapper should now display the selected value
    const checkVerified = () => {
      const afterValue = readCustomDropdownValue(clickableTrigger).toLowerCase();
      return !isPlaceholderOption(afterValue) && (
        afterValue.includes(selectedOptionText.toLowerCase()) ||
        normalizeLabel(afterValue).includes(normalizeLabel(selectedOptionText))
      );
    };

    let verified = checkVerified();
    if (!verified) {
      await sleep(150);
      verified = checkVerified();
    }

    if (!verified) {
      return { success: false, reason: 'verification_failed', selectedValue: selectedOptionText };
    }
    return { success: true, reason: 'filled', selectedValue: selectedOptionText };
  }

  // ── Standalone Size Control Detection & Handler ────────────────────────────
  function findSizeControl(templateSizes = [], scope = document) {
    const root = (scope && scope.querySelectorAll) ? scope : document;
    function selectSupportsTemplate(selectEl) {
      if (!selectEl || selectEl.tagName !== 'SELECT' || !Array.isArray(templateSizes) || templateSizes.length === 0) return true;
      if (templateSizes.length > 1 && !selectEl.multiple) return false;
      const options = Array.from(selectEl.options).map(o => normalizeSizeLabel(o.text || o.value));
      return templateSizes.some(ts => {
        const norm = normalizeSizeLabel(ts.size || ts.sizeLabel);
        return options.includes(norm);
      });
    }

    // Priority 0: New Meesho UI "Select Sizes" role="group" dialog trigger (can be <button> or <div role="button">)
    const newUiSizeBtn = root.querySelector(
      '[role="group"][aria-label="Select Sizes" i] [aria-haspopup="dialog"], ' +
      '[role="group"][aria-label="Select Sizes" i] [role="button"], ' +
      '[role="group"][aria-label="Select Sizes" i] button'
    );
    if (newUiSizeBtn && !isSubmitButton(newUiSizeBtn)) return newUiSizeBtn;

    // Priority 1: Direct label search for "Size", "Sizes", "Select Size", etc.
    const labelCandidates = Array.from(root.querySelectorAll('label, [class*="label" i], span, p, div'));
    for (const lbl of labelCandidates) {
      if (lbl.tagName !== 'LABEL' && lbl.children.length > 5) continue;
      if (lbl.querySelector('input:not([type="hidden"]), select, textarea') && !lbl.querySelector('[role="combobox"]')) continue;
      const clean = sanitizeSizeText(lbl.textContent || '');
      const norm = normalizeLabel(clean);
      if (norm === 'size' || norm === 'sizes' || norm === 'select size' || norm === 'select sizes' || norm === 'product size' || norm === 'choose size' || /^sizes?\s*\*?$/i.test(norm)) {
        if (norm.includes('chart') || norm.includes('guide') || /bust|length|hip|shoulder|waist|chest|inventory|weight/i.test(norm)) continue;

        // 1a. htmlFor attribute
        if (lbl.htmlFor) {
          const target = (root.querySelector ? root.querySelector(`#${CSS.escape ? CSS.escape(lbl.htmlFor) : lbl.htmlFor}`) : null) || document.getElementById(lbl.htmlFor);
          if (target && !isSubmitButton(target) && selectSupportsTemplate(target)) return target;
        }

        // 1b. Control inside the label
        const inside = lbl.querySelector('select, [role="combobox"], [aria-haspopup], [class*="custom-dropdown-trigger"], [class*="dropdown"], button[type="button"], input:not([type="hidden"])');
        if (inside && !isSubmitButton(inside) && selectSupportsTemplate(inside)) return inside;

        // 1c. Next element sibling
        let next = lbl.nextElementSibling;
        while (next && /span|\*|sup|small/i.test(next.tagName)) {
          next = next.nextElementSibling;
        }
        if (next) {
          if (/select|button|input/i.test(next.tagName) || next.getAttribute('role') === 'combobox' || next.getAttribute('aria-haspopup') || next.classList.contains('custom-dropdown-trigger')) {
            if (!isSubmitButton(next) && selectSupportsTemplate(next)) return next;
          }
          const innerCtrl = next.querySelector('select, [role="combobox"], [aria-haspopup], [class*="custom-dropdown-trigger"], [class*="dropdown"], button[type="button"], div[tabindex="0"], input:not([type="hidden"])');
          if (innerCtrl && !isSubmitButton(innerCtrl) && selectSupportsTemplate(innerCtrl)) return innerCtrl;
        }

        // 1d. Sibling inside ancestor containers (up to 4 levels)
        let parent = lbl.parentElement;
        for (let depth = 0; depth < 4 && parent && parent !== document.body && parent !== root.parentElement; depth++) {
          const ctrlCandidates = Array.from(parent.querySelectorAll('select, [role="combobox"], [aria-haspopup], [class*="custom-dropdown-trigger"], [class*="dropdown-trigger"], [class*="dropdown"], [class*="size-select"], [class*="sizeSelect"], button[type="button"], div[tabindex="0"], input:not([type="hidden"])'));
          const ctrl = ctrlCandidates.find(c => {
            if (isSubmitButton(c) || c === lbl || lbl.contains(c)) return false;
            if (!selectSupportsTemplate(c)) return false;
            if (lbl.compareDocumentPosition) {
              const pos = lbl.compareDocumentPosition(c);
              return (pos & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
            }
            return true;
          });
          if (ctrl) return ctrl;
          parent = parent.parentElement;
        }
      }
    }

    // Priority 2: Check candidate controls whose accessible label is "size" or "sizes"
    const allCtrls = Array.from(root.querySelectorAll(
      'select, [role="combobox"], [aria-haspopup="listbox"], [aria-haspopup="true"], [class*="custom-dropdown-trigger"], [class*="dropdown"], button[type="button"], div[tabindex="0"], input:not([type="hidden"])'
    ));
    for (const el of allCtrls) {
      if (isSubmitButton(el) || !selectSupportsTemplate(el)) continue;
      const raw = getLabel(el);
      if (!raw) continue;
      const norm = normalizeLabel(raw);
      if (norm === 'size' || norm === 'sizes' || norm === 'select size' || norm === 'select sizes' || norm === 'product size' || norm === 'catalog product size' || /^sizes?\s*\*?$/i.test(norm)) {
        if (!norm.includes('chart') && !norm.includes('guide') && !/bust|length|hip|shoulder|waist|chest|inventory|weight/i.test(norm)) {
          return el;
        }
      }
    }

    // Priority 3: Check headings matching "Product, Size and Inventory" or "Size"
    const sectionHeadings = Array.from(root.querySelectorAll('h1, h2, h3, h4, h5, h6, legend, [class*="header" i], [class*="title" i]'));
    for (const h of sectionHeadings) {
      const text = normalizeLabel(h.textContent || '');
      if (text.includes('size and inventory') || text.includes('product size') || text.includes('product size and inventory')) {
        const section = h.closest('section, fieldset, form, div') || h.parentElement;
        if (section) {
          const ctrl = section.querySelector('select, [role="combobox"], [aria-haspopup], [class*="size-select"], [class*="sizeSelect"], [class*="dropdown"]');
          if (ctrl && !isSubmitButton(ctrl) && selectSupportsTemplate(ctrl)) return ctrl;
        }
      }
    }

    // Priority 4: Known attribute selectors
    const selectors = [
      'select[name*="size" i]',
      'select[id*="size" i]',
      'select[aria-label*="size" i]',
      '[role="combobox"][aria-label*="size" i]',
      '[role="combobox"][id*="size" i]',
      '[class*="size-select"][role="combobox"]',
      '[class*="sizeSelect"][role="combobox"]',
      '[aria-haspopup="listbox"][aria-label*="size" i]',
      '[id*="size" i] select',
      '[id*="size" i] [role="combobox"]',
      '[class*="size" i] select',
      '[class*="size" i] [role="combobox"]',
      '.size-selector-bar',
      '.size-pills',
      '.size-chips',
      '[class*="size-container" i]',
      '[class*="sizeContainer" i]',
      '[class*="size-group" i]',
      '[class*="sizeGroup" i]',
    ];
    for (const sel of selectors) {
      const el = root.querySelector(sel);
      if (el && !isSubmitButton(el) && selectSupportsTemplate(el)) {
        const raw = getLabel(el);
        const norm = normalizeLabel(raw);
        if (norm.includes('chart') || norm.includes('guide') || /bust|length|hip|shoulder|waist|chest|inventory|weight/i.test(norm)) continue;
        return el;
      }
    }
    const anyPill = root.querySelector('.size-pill, .size-chip, button[class*="size" i]');
    if (anyPill && anyPill.parentElement) {
      return anyPill.parentElement;
    }
    return null;
  }

  async function handleSizeControl(controlEl, templateSizes, overwriteExisting) {
    if (!controlEl || !templateSizes || templateSizes.length === 0) return { success: false };

    const isNativeSelect = controlEl.tagName === 'SELECT';
    const isMultiSelect = isNativeSelect
      ? controlEl.multiple
      : (controlEl.getAttribute('aria-multiselectable') === 'true' || controlEl.classList.contains('multi-select') || controlEl.classList.contains('multiselect') || templateSizes.length > 1);

    const targetLabels = new Set(templateSizes.map(s => normalizeSizeLabel(s.size || s.sizeLabel)).filter(Boolean));
    const selectedSizes = [];

    // 1. Native Select Element
    if (isNativeSelect) {
      if (isMultiSelect && controlEl.multiple) {
        let changed = false;
        for (const opt of controlEl.options) {
          if (isPlaceholderOption(opt.text)) continue;
          const optNorm = normalizeSizeLabel(opt.text);
          if (targetLabels.has(optNorm)) {
            if (!opt.selected) { opt.selected = true; changed = true; }
            selectedSizes.push(opt.text.trim());
          }
        }
        if (changed) {
          controlEl.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
        }
      } else {
        // Single-select: select EXACTLY one size
        const targetSize = templateSizes[0]?.size || templateSizes[0]?.sizeLabel;
        if (!targetSize) return { success: false };
        const normTarget = normalizeSizeLabel(targetSize);
        const opt = Array.from(controlEl.options).find(o => !isPlaceholderOption(o.text) && (normalizeSizeLabel(o.text) === normTarget || o.text.trim().toLowerCase() === targetSize.trim().toLowerCase()));
        if (opt) {
          controlEl.value = opt.value;
          controlEl.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
          selectedSizes.push(opt.text.trim());
        }
      }
      return { success: selectedSizes.length > 0, selectedSizes };
    }

    // 2. Checkbox Container (if sizes are listed as checkboxes on page)
    const checkboxes = Array.from(controlEl.querySelectorAll('input[type="checkbox"]'));
    if (checkboxes.length > 0) {
      for (const cb of checkboxes) {
        let lbl = cb.value || cb.labels?.[0]?.textContent || cb.nextElementSibling?.textContent || '';
        const norm = normalizeSizeLabel(lbl);
        if (targetLabels.has(norm)) {
          if (!cb.checked) {
            cb.click();
            cb.checked = true;
            cb.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
            await sleep(100);
          }
          selectedSizes.push(lbl.trim());
        }
      }
      if (selectedSizes.length > 0) {
        return { success: true, selectedSizes };
      }
    }

    // 3. Pill / Chip Container (if sizes are pills/buttons)
    if (controlEl.classList.contains('size-selector-bar') || controlEl.querySelector('.size-pill, .size-chip, button[class*="size" i]')) {
      const pills = Array.from(controlEl.querySelectorAll('.size-pill, .size-chip, button[class*="size" i]'));
      if (pills.length > 0) {
        for (const pill of pills) {
          const pillNorm = normalizeSizeLabel(pill.textContent);
          const isSelected = pill.classList.contains('active') || pill.classList.contains('selected') || pill.getAttribute('aria-selected') === 'true';
          if (targetLabels.has(pillNorm)) {
            if (!isSelected) {
              pill.click();
              await sleep(100);
            }
            selectedSizes.push(pill.textContent.trim());
          }
        }
        if (selectedSizes.length > 0) {
          return { success: true, selectedSizes };
        }
      }
    }

    // 4. Custom Dropdown / Combobox / Popover Trigger (Live Meesho)
    let clickableTrigger = controlEl;
    if (controlEl.tagName === 'LABEL') {
      clickableTrigger = controlEl.nextElementSibling || controlEl.parentElement?.querySelector('[role="combobox"], [tabindex], button, [class*="select" i]') || controlEl;
    }
    const innerClickable = clickableTrigger.querySelector('[role="combobox"], [role="button"], [class*="trigger" i], [class*="control" i], div[tabindex="0"], button, input') || clickableTrigger;

    const targetTrigger = (innerClickable && innerClickable !== clickableTrigger && (innerClickable.offsetParent !== null || innerClickable.getAttribute?.('role') === 'combobox'))
      ? innerClickable
      : clickableTrigger;

    // Check if control already has all target sizes selected (e.g. value="S, M, L")
    const currentVal = (controlEl.value || targetTrigger.value || controlEl.textContent || targetTrigger.textContent || '').trim();
    if (currentVal) {
      const currentNorm = normalizeSizeLabel(currentVal);
      const allAlreadySelected = Array.from(targetLabels).every(t => currentNorm.includes(t));
      if (allAlreadySelected && targetLabels.size > 0) {
        return { success: true, selectedSizes: Array.from(templateSizes.map(s => s.size || s.sizeLabel)) };
      }
    }

    const isAlreadyOpen = targetTrigger.getAttribute?.('aria-expanded') === 'true' ||
      targetTrigger.classList?.contains('open') ||
      targetTrigger.parentElement?.querySelector?.('.custom-dropdown-menu.open, [role="listbox"].open') !== null ||
      document.querySelector('.MuiPopover-root, .MuiModal-root') !== null;

    const isNewUiDialogTrigger = targetTrigger.getAttribute?.('aria-haspopup') === 'dialog';
    if (!isAlreadyOpen) {
      targetTrigger.scrollIntoView({ block: 'nearest' });
      targetTrigger.focus?.();
      if (isNewUiDialogTrigger) {
        // Radix / floating-ui dialog triggers toggle on pointerdown/click; dispatch a single click()
        targetTrigger.click();
      } else {
        targetTrigger.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }));
        targetTrigger.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
        targetTrigger.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true }));
        targetTrigger.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true }));
        targetTrigger.click();
        targetTrigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', code: 'ArrowDown', keyCode: 40, bubbles: true }));
      }
    }

    const startTime = Date.now();
    let menu = null;
    let optionEls = [];

    while (Date.now() - startTime < 2500) {
      if (isNewUiDialogTrigger) {
        const dlg = document.querySelector('[role="dialog"]');
        const lb = dlg?.querySelector('[role="listbox"][aria-multiselectable="true"]') ||
          document.querySelector('[role="listbox"][aria-multiselectable="true"]');
        if (lb) {
          const labels = Array.from(lb.querySelectorAll('label, [role="option"]')).filter(el => {
            return !!el.querySelector('input[type="checkbox"], [role="checkbox"]') && !!el.textContent?.trim();
          });
          if (labels.length > 0) {
            optionEls = labels;
            menu = dlg || lb;
            break;
          }
        }
      }

      menu = isNewUiDialogTrigger
        ? (document.querySelector('[role="listbox"][aria-multiselectable="true"], [role="dialog"] [role="listbox"], [role="dialog"]') || findAssociatedMenu(targetTrigger))
        : findAssociatedMenu(targetTrigger);

      const searchContainers = [menu, document.querySelector('.MuiPopover-root, .MuiModal-root, [role="dialog"]')].filter(Boolean);
      for (const container of searchContainers) {
        // Strategy 1: Direct Meesho MUI Popover size rows (<div class="..."><svg/><p>S</p></div>)
        const muiSizeRows = Array.from(container.querySelectorAll('div, li, [role="option"], [role="menuitem"], label')).filter(el => {
          if (el.children.length === 0 || el.children.length > 4) return false;
          const hasCheck = el.querySelector('svg, input[type="checkbox"], [role="checkbox"]');
          if (!hasCheck || el.querySelectorAll('svg').length > 1) return false;
          const p = el.querySelector('p, span') || el;
          const txt = normalizeSizeLabel(sanitizeSizeText(p.textContent || el.textContent || ''));
          return KNOWN_MEESHO_SIZES.has(txt) || targetLabels.has(txt);
        });

        if (muiSizeRows.length > 0) {
          optionEls = muiSizeRows;
          menu = container;
          break;
        }

        // Strategy 2: Standard dropdown options (excluding empty sentinel divs)
        const rawOptions = Array.from(container.querySelectorAll(
          '[role="option"], [role="menuitem"], [role="checkbox"], li, [class*="option" i], [class*="item" i], [class*="row" i], [class*="Option" i], [class*="Item" i]'
        ));
        const filtered = rawOptions.filter(el => {
          if (!el.textContent?.trim() || el.tagName === 'LABEL' || el.tagName === 'INPUT' || el.classList.contains('dropdown-actions')) return false;
          const parentOption = el.parentElement?.closest('[role="option"], [role="menuitem"], li, [class*="option" i]');
          return !parentOption || parentOption === container;
        });

        if (filtered.length > 0) {
          optionEls = filtered;
          menu = container;
          break;
        }

        if (container.children.length > 0) {
          const validChildren = Array.from(container.children).filter(el => el.textContent?.trim() && !el.classList.contains('dropdown-actions') && el.tagName !== 'BUTTON');
          if (validChildren.length > 0) {
            optionEls = validChildren;
            menu = container;
            break;
          }
        }
      }

      // Strategy B: If no menu found yet, search visible elements containing known Meesho sizes
      // (Skip for New UI dialog triggers so we never accidentally match size labels in the background table)
      if (optionEls.length === 0 && !isNewUiDialogTrigger) {
        const visibleCandidates = Array.from(document.querySelectorAll('li, label, [role="option"], div[role="button"], div[tabindex], div[class*="item" i], div[class*="option" i], p, span, div')).filter(el => {
          const r = el.getBoundingClientRect();
          return (r.width > 0 || r.height > 0 || el.offsetParent !== null) && el.children.length <= 4;
        });
        const matchedKnown = visibleCandidates.filter(el => {
          const p = el.querySelector('p, span') || el;
          const t = normalizeSizeLabel(sanitizeSizeText(p.textContent || el.textContent || ''));
          return (KNOWN_MEESHO_SIZES.has(t) || targetLabels.has(t)) && !isInvalidSizeLabel(t);
        });
        if (matchedKnown.length > 0) {
          optionEls = matchedKnown;
          menu = matchedKnown[0].parentElement;
          break;
        }
      } else {
        break;
      }

      await sleep(60);
    }

    if (optionEls.length > 0) {
      const handledTargets = new Set();

      for (const opt of optionEls) {
        if (isPlaceholderOption(opt.textContent)) continue;
        const optClean = sanitizeSizeText(opt.textContent || '');
        const optNorm = normalizeSizeLabel(optClean);
        const optVal = opt.dataset?.value || opt.getAttribute?.('data-value') || opt.getAttribute?.('aria-label') || '';
        const optValNorm = normalizeSizeLabel(optVal);

        // Check if this option matches any target size with high precision
        let matchedTarget = null;
        for (const ts of templateSizes) {
          const targetName = ts.size || ts.sizeLabel || '';
          const targetNorm = normalizeSizeLabel(targetName);
          if (!targetNorm) continue;
          if (handledTargets.has(targetNorm)) continue;

          // 1. Exact normalized match (e.g. "top m bottom l" === "top m bottom l", "m" === "m", "0-6 months" === "0-6 months")
          if (optNorm === targetNorm || (optValNorm && optValNorm === targetNorm)) {
            matchedTarget = targetName;
            break;
          }
          // 2. Exact clean match
          if (optClean.toLowerCase() === targetName.toLowerCase() || (optVal && optVal.toLowerCase() === targetName.toLowerCase())) {
            matchedTarget = targetName;
            break;
          }
          // 3. Word boundary match for compound labels like "Size M" or "M (Chest 38)"
          const escaped = targetNorm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const wordRegex = new RegExp('(?:^|\\s|,|\\()(' + escaped + ')(?:$|\\s|,|\\))', 'i');
          if (wordRegex.test(optNorm) || (optValNorm && wordRegex.test(optValNorm))) {
            matchedTarget = targetName;
            break;
          }
        }

        if (matchedTarget) {
          const targetNorm = normalizeSizeLabel(matchedTarget);
          handledTargets.add(targetNorm);

          // Check if already selected
          const cb = opt.querySelector('input[type="checkbox"]');
          const svgPath = opt.querySelector('svg path[clip-rule="evenodd"], svg [fill="#3C29B7"]');
          const isSelected = cb
            ? (cb.checked || cb.getAttribute('aria-checked') === 'true')
            : (svgPath !== null || opt.getAttribute('aria-selected') === 'true' || opt.classList.contains('selected') || opt.classList.contains('active') || opt.getAttribute('data-selected') === 'true');

          if (!isSelected) {
            const svg = opt.querySelector('svg');
            if (svg) {
              const rect = svg.getBoundingClientRect();
              const evtInit = {
                bubbles: true,
                cancelable: true,
                view: window,
                clientX: rect.left + (rect.width ? rect.width / 2 : 0),
                clientY: rect.top + (rect.height ? rect.height / 2 : 0)
              };
              svg.dispatchEvent(new PointerEvent('pointerdown', evtInit));
              svg.dispatchEvent(new MouseEvent('mousedown', evtInit));
              svg.dispatchEvent(new PointerEvent('pointerup', evtInit));
              svg.dispatchEvent(new MouseEvent('mouseup', evtInit));
              svg.dispatchEvent(new MouseEvent('click', evtInit));

              const propKey = Object.keys(svg).find(k => k.startsWith('__reactProps$'));
              if (typeof svg[propKey]?.onClick === 'function') {
                try { svg[propKey].onClick({ stopPropagation: () => { }, preventDefault: () => { } }); } catch (_) { }
              }
            } else {
              opt.scrollIntoView({ block: 'nearest' });
              opt.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }));
              opt.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
              opt.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true }));
              opt.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true }));
              opt.click();
            }

            if (cb && !cb.checked) {
              cb.click();
              if (!cb.checked) {
                cb.checked = true;
                cb.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
                cb.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
              }
            }
            await sleep(100);
          }
          selectedSizes.push(matchedTarget);
          if (!isMultiSelect && templateSizes.length === 1) break;
        }
      }

      // Close the menu cleanly only if it is still visible in the DOM
      const isMenuStillOpen = (menu && document.body.contains(menu) && (menu.offsetParent !== null || menu.getBoundingClientRect().height > 0 || menu.classList.contains('open'))) ||
        document.querySelector('.MuiPopover-root, .MuiModal-root') !== null;
      if (isMenuStillOpen) {
        const searchRoot = menu?.closest?.('[role="dialog"], .MuiPopover-root, .MuiModal-root, [data-radix-popper-content-wrapper]') ||
          document.querySelector('.MuiPopover-root, .MuiModal-root, [role="dialog"]') ||
          menu?.parentElement?.parentElement ||
          menu?.parentElement ||
          menu ||
          document;
        const confirmBtn = Array.from(searchRoot.querySelectorAll('button, [role="button"], div, p, span')).find(b => {
          const t = b.textContent.trim().toLowerCase();
          return t === 'apply' || t === 'done' || /^(apply|done|confirm|submit|save|ok)$/i.test(t);
        });

        if (confirmBtn) {
          const targetBtn = confirmBtn.closest('button, [role="button"]') || confirmBtn;
          targetBtn.click();
          await sleep(200);
        } else {
          targetTrigger.click();
          await sleep(100);
        }
      }
    }

    return { success: selectedSizes.length > 0, selectedSizes };
  }

  // ── Product/Catalog detection (multi-catalog & multi-product support) ────────
  function simulateClick(el) {
    if (!el) return;
    const target = el.closest('button, [role="button"], [role="tab"], a, li') || el;
    try { target.focus?.(); } catch (e) { }
    const opts = { bubbles: true, cancelable: true, view: window };
    target.dispatchEvent(new MouseEvent('mousedown', opts));
    target.dispatchEvent(new MouseEvent('mouseup', opts));
    target.dispatchEvent(new MouseEvent('click', opts));
    if (typeof target.click === 'function') {
      try { target.click(); } catch (e) { }
    }
  }

  async function waitForFields(scope = document, timeoutMs = 2500) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const controls = scope.querySelectorAll(CONTROL_SELECTOR);
      if (controls.length >= 2) return true;
      await sleep(150);
    }
    return false;
  }

  // Strategy 1: Explicit numbered Product / Catalog / Variant elements
  function detectNumberedProducts() {
    const prodRegex = /\b(product|catalog|item|variant|variation)\s*[-#:]?\s*(\d+)\b/i;
    const candidates = Array.from(document.querySelectorAll(
      'button, [role="tab"], [role="button"], a, li, span, p, h3, h4, h5, h6, ' +
      'div[class*="product" i], div[class*="item" i], div[class*="card" i], div[class*="tab" i], div[class*="step" i], div[class*="tile" i]'
    ));

    const byNumber = new Map();

    for (const el of candidates) {
      const text = el.textContent?.trim() || '';
      if (!text || text.length > 80) continue;

      const m = text.match(prodRegex);
      if (!m) continue;

      const num = parseInt(m[2], 10);
      if (num < 1 || num > 50) continue;

      const clickable = el.closest('button, [role="tab"], [role="button"], a, li, div[class*="card" i], div[class*="item" i]') || el;

      let label = text.replace(/\s+/g, ' ');
      if (label.length > 30) {
        label = `${m[1].charAt(0).toUpperCase() + m[1].slice(1).toLowerCase()} ${num}`;
      }

      if (!byNumber.has(num)) {
        byNumber.set(num, { num, element: clickable, label });
      }
    }

    if (byNumber.size > 1 && byNumber.has(1) && byNumber.has(2)) {
      const sorted = Array.from(byNumber.values()).sort((a, b) => a.num - b.num);
      return sorted.map((p, idx) => ({
        index: idx,
        type: 'tab',
        label: p.label || `Product ${p.num}`,
        element: p.element,
      }));
    }

    return [];
  }

  // Strategy 2: "Add Details" or "Edit Details" product action cards / buttons
  function detectProductActionCards() {
    const actionBtns = Array.from(document.querySelectorAll('button, a, [role="button"], div[class*="btn" i]'))
      .filter(el => {
        const txt = el.textContent?.trim().toLowerCase() || '';
        return /^(add\s+details|edit\s+details|add\s+product\s+details|edit\s+product)$/i.test(txt);
      });

    if (actionBtns.length > 1) {
      return actionBtns.map((btn, idx) => ({
        index: idx,
        type: 'tab',
        label: `Product ${idx + 1}`,
        element: btn,
      }));
    }
    return [];
  }

  // Strategy 3: Links or cards with product_identifier or cataloging product edit links
  function detectProductIdentifierElements() {
    const candidateEls = Array.from(document.querySelectorAll(
      'a[href*="product_identifier"], [data-product-identifier], [data-product-id], a[href*="/single/edit"]'
    ));

    if (candidateEls.length > 1) {
      const seen = new Set();
      const unique = [];
      for (const el of candidateEls) {
        const key = el.getAttribute('href') || el.getAttribute('data-product-identifier') || el.getAttribute('data-product-id');
        if (key && !seen.has(key)) {
          seen.add(key);
          unique.push(el);
        }
      }

      if (unique.length > 1) {
        return unique.map((el, idx) => {
          let label = el.textContent?.trim().replace(/\s+/g, ' ');
          if (!label || label.length > 35 || /^(edit|add|view|click)$/i.test(label)) {
            label = `Product ${idx + 1}`;
          }
          return {
            index: idx,
            type: 'tab',
            label,
            element: el,
          };
        });
      }
    }
    return [];
  }

  // Strategy 4: Tab selectors (filter out main site navigation)
  function detectProductTabs() {
    const tabSels = [
      '[role="tab"]',
      '.product-tab',
      'button[class*="Tab"]',
      'div[class*="tab"][role="button"]',
      'li[class*="tab" i]',
      'a[class*="tab" i]',
      '[data-testid*="tab" i]',
      '[data-testid*="product" i]',
      '[class*="product-tab" i]',
      '[class*="productTab" i]',
      '[class*="catalog-tab" i]',
      '[class*="catalogTab" i]',
    ];

    const isNavigationTab = (text) => {
      const lower = text.toLowerCase();
      return /orders|returns|inventory|payments|help|settings|support|home|bulk\s+upload|bulk\s+catalog/i.test(lower) ||
        /product\s*images\s*(&|and)?\s*details|shipping\s*(&|and)?\s*price|^(\d+\s*)?variants\b/i.test(lower);
    };

    for (const sel of tabSels) {
      const tabs = Array.from(document.querySelectorAll(sel));
      const validTabs = tabs.filter(t => !isNavigationTab(t.textContent?.trim() || ''));
      const productTabs = validTabs.filter(t => /product\s*[-#:]?\s*\d+|catalog\s*[-#:]?\s*\d+|variant\s*[-#:]?\s*\d+|variation\s*[-#:]?\s*\d+|item\s*[-#:]?\s*\d+|\b\d+\b/i.test(t.textContent.trim()));
      if (productTabs.length > 1) {
        return productTabs.map((t, idx) => ({
          index: idx,
          type: 'tab',
          label: t.textContent?.trim().replace(/\s+/g, ' ') || `Product ${idx + 1}`,
          element: t,
        }));
      }
      if (validTabs.length > 1 && validTabs.length <= 15 && sel !== '[role="tab"]') {
        return validTabs.map((t, idx) => ({
          index: idx,
          type: 'tab',
          label: t.textContent?.trim().replace(/\s+/g, ' ') || `Product ${idx + 1}`,
          element: t,
        }));
      }
    }
    return [];
  }

  // Strategy 4: Duplicate standard catalog fields on page
  function detectCatalogsByDuplicateFields() {
    const controls = Array.from(document.querySelectorAll(CONTROL_SELECTOR)).filter(c => !isSubmitButton(c));
    const fieldInstances = {};
    for (const ctrl of controls) {
      const raw = getLabel(ctrl);
      if (!raw) continue;
      const k = lookupGlobalKey(normalizeLabel(raw));
      if (k) {
        if (!fieldInstances[k]) fieldInstances[k] = [];
        fieldInstances[k].push(ctrl);
      }
    }

    const anchorKeys = ['gst', 'hsnCode', 'netQuantity', 'netWeight', 'fabric', 'genericName', 'color'];
    const counts = anchorKeys.map(k => fieldInstances[k]?.length || 0).filter(c => c > 1);

    if (counts.length >= 2) {
      const maxCount = Math.max(...counts);
      if (maxCount > 1 && maxCount <= 20) {
        const anchorList = fieldInstances['gst'] || fieldInstances['hsnCode'] || fieldInstances['netQuantity'] || [];
        if (anchorList.length === maxCount) {
          anchorList.sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);
          return anchorList.map((anchorCtrl, idx) => {
            const container = anchorCtrl.closest('form, section, fieldset, [class*="card" i], [class*="section" i], [class*="container" i], div[class*="item" i]') || anchorCtrl.parentElement?.parentElement || document.body;
            return {
              index: idx,
              type: 'container',
              label: `Catalog ${idx + 1}`,
              element: container,
            };
          });
        }
      }
    }
    return [];
  }

  // Strategy 5: Distinct container sections with catalog fields
  function detectCatalogContainers() {
    const candidateSelectors = [
      '[data-testid*="catalog" i]',
      '[data-testid*="product" i]',
      '[class*="catalog-item" i]',
      '[class*="catalog-card" i]',
      '[class*="catalogCard" i]',
      '[class*="catalog-container" i]',
      '[class*="catalogContainer" i]',
      '[class*="catalog-section" i]',
      '[class*="product-card" i]',
      '[class*="productCard" i]',
      '[class*="product-item" i]',
      '[class*="productItem" i]',
      '[class*="product-container" i]',
      '[class*="productContainer" i]',
      '[class*="product-section" i]',
      '[class*="accordion-item" i]',
      '[class*="collapse-item" i]',
      '[class*="Accordion" i]',
      'form',
      'fieldset',
      'section',
      'div[class*="card" i]',
      'div[class*="Card" i]'
    ];

    const matched = [];
    const seen = new Set();

    for (const sel of candidateSelectors) {
      const list = Array.from(document.querySelectorAll(sel));
      for (const el of list) {
        if (seen.has(el)) continue;

        const foundKeys = new Set();
        const controls = el.querySelectorAll(CONTROL_SELECTOR);
        for (const ctrl of controls) {
          if (isSubmitButton(ctrl)) continue;
          const raw = getLabel(ctrl);
          if (!raw) continue;
          const k = lookupGlobalKey(normalizeLabel(raw));
          if (k) foundKeys.add(k);
        }

        // Must have at least 2 distinct catalog fields (e.g. GST, HSN, Fabric, etc.)
        if (foundKeys.size >= 2) {
          seen.add(el);
          matched.push({ element: el, keyCount: foundKeys.size });
        }
      }
    }

    const topContainers = matched.filter(c => {
      return !matched.some(other => other !== c && other.element.contains(c.element) && other.keyCount >= c.keyCount);
    });

    if (topContainers.length > 1) {
      return topContainers.map((c, idx) => {
        let label = '';
        const heading = c.element.querySelector('h1, h2, h3, h4, h5, h6, [class*="heading" i], [class*="title" i], [class*="header" i], [class*="name" i]');
        if (heading) {
          const hText = heading.textContent.trim().replace(/\s+/g, ' ');
          if (hText && hText.length < 50 && !/^(submit|save|add|upload|cancel|delete|filter)/i.test(hText)) {
            label = hText;
          }
        }
        if (!label) {
          label = `Catalog ${idx + 1}`;
        }
        return {
          index: idx,
          type: 'container',
          label,
          element: c.element,
        };
      });
    }

    return [];
  }

  // ── UI Version Detector (Legacy vs Updated New Meesho UI) ─────────────────
  function detectMeeshoUIVersion(scope = document) {
    const root = (scope && scope.querySelector) ? scope : document;

    // 1. New UI top stepper tabs ("1 Product Images & Details", "2 Shipping & Price", "3 Variants")
    const tablist = root.querySelector('[role="tablist"]');
    if (tablist) {
      const tabs = Array.from(tablist.querySelectorAll('[role="tab"]'));
      if (tabs.some(t => /product\s*images\s*(&|and)?\s*details|shipping\s*(&|and)?\s*price/i.test(t.textContent || ''))) {
        return 'new';
      }
    }

    // 2. New UI tables (Price and stock details by size / Size chart measurements)
    if (root.querySelector('table[aria-label*="Price and stock" i], table[aria-label*="Size chart" i], [aria-label*="for size " i]')) {
      return 'new';
    }

    // 3. New UI role="group" with button[aria-haspopup="listbox"|"dialog"]
    if (root.querySelector('[role="group"] button[aria-haspopup="listbox"], [role="group"] button[aria-haspopup="dialog"]')) {
      return 'new';
    }

    // 4. New UI section headings
    const headings = Array.from(root.querySelectorAll('h3'));
    if (headings.some(h => /^(Product Images|Product Details|Government Required Details|Prices & Stock details|Size Chart|Add Variants of this product)\*?$/i.test((h.textContent || '').trim()))) {
      return 'new';
    }

    // 5. New UI start-mode radio or revamped modal
    const radios = Array.from(root.querySelectorAll('[role="radio"], input[type="radio"]'));
    if (radios.some(r => /start with product (image|type)/i.test(r.textContent || r.getAttribute('aria-label') || ''))) {
      return 'new';
    }

    return 'legacy';
  }

  function waitForElement(selectorOrFn, root = document, timeoutMs = 3000) {
    return new Promise((resolve) => {
      const check = () => (typeof selectorOrFn === 'function' ? selectorOrFn(root) : root.querySelector(selectorOrFn));
      const initial = check();
      if (initial) { resolve(initial); return; }

      let settled = false;
      const done = (val) => {
        if (settled) return;
        settled = true;
        observer?.disconnect();
        clearTimeout(timer);
        resolve(val);
      };

      const observer = typeof MutationObserver !== 'undefined'
        ? new MutationObserver(() => {
          const found = check();
          if (found) done(found);
        })
        : null;
      if (observer && (root.nodeType === 1 || root.nodeType === 9)) {
        observer.observe(root === document ? (document.body || document.documentElement) : root, { childList: true, subtree: true });
      }
      const timer = setTimeout(() => done(check() || null), timeoutMs);
    });
  }

  function detectCatalogs() {
    const uiVersion = detectMeeshoUIVersion(document);

    // 1. Explicit numbered products (Product 1, Product 2, etc.)
    const numbered = detectNumberedProducts();
    if (numbered.length > 1) {
      return numbered.map(c => ({ ...c, uiVersion }));
    }

    // 2. Action buttons/cards (Add Details, Edit Details)
    const actionCards = detectProductActionCards();
    if (actionCards.length > 1) {
      return actionCards.map(c => ({ ...c, uiVersion }));
    }

    // 3. Product identifier links or cards
    const idLinks = detectProductIdentifierElements();
    if (idLinks.length > 1) {
      return idLinks.map(c => ({ ...c, uiVersion }));
    }

    // 4. Product / catalog tabs (skip on New UI since its [role="tab"] elements are workflow steps)
    if (uiVersion !== 'new') {
      const tabs = detectProductTabs();
      if (tabs.length > 1) {
        return tabs.map(c => ({ ...c, uiVersion }));
      }
    }

    // 4. Duplicate fields across page
    const dupFields = detectCatalogsByDuplicateFields();
    if (dupFields.length > 1) {
      return dupFields.map(c => ({ ...c, uiVersion }));
    }

    // 5. Multi-container sections
    const containers = detectCatalogContainers();
    if (containers.length > 1) {
      return containers.map(c => ({ ...c, uiVersion }));
    }

    // Fallback: single catalog on page
    return [{
      index: 0,
      type: 'single',
      label: 'Current Catalog',
      element: document.body,
      uiVersion,
    }];
  }

  function getCatalogList() {
    return detectCatalogs().map(c => ({
      index: c.index,
      type: c.type,
      label: c.label,
    }));
  }

  async function captureCatalogForm(catalogIndex) {
    const catalogs = detectCatalogs();
    let target = catalogs[0];
    if (catalogIndex !== undefined && catalogIndex !== null && catalogIndex !== 'all') {
      const idx = parseInt(catalogIndex, 10);
      target = catalogs[idx] || catalogs[0];
    }

    let scope = document;
    if (target.type === 'tab' && target.element) {
      simulateClick(target.element);
      await sleep(500);
      await waitForFields(document, 2500);
      scope = document;
    } else if (target.type === 'container' && target.element) {
      const expandBtn = target.element.querySelector('[aria-expanded="false"]');
      if (expandBtn) {
        simulateClick(expandBtn);
        await sleep(300);
      }
      scope = target.element;
    }

    const result = captureCurrentForm(scope);
    result.catalogIndex = target.index;
    result.catalogLabel = target.label;
    return result;
  }

  async function captureAllCatalogs() {
    const catalogs = detectCatalogs();
    const capturedList = [];
    for (const cat of catalogs) {
      let scope = document;
      if (cat.type === 'tab' && cat.element) {
        simulateClick(cat.element);
        await sleep(500);
        await waitForFields(document, 2500);
        scope = document;
      } else if (cat.type === 'container' && cat.element) {
        const expandBtn = cat.element.querySelector('[aria-expanded="false"]');
        if (expandBtn) {
          simulateClick(expandBtn);
          await sleep(300);
        }
        scope = cat.element;
      }
      const data = captureCurrentForm(scope);
      capturedList.push({
        catalogIndex: cat.index,
        catalogLabel: cat.label,
        ...data,
      });
      await sleep(150);
    }
    return capturedList;
  }

  function isTab2Visible(scope = document) {
    const hasGov = !!scope.querySelector?.('[role="group"][aria-label*="HSN" i], [role="group"][aria-label*="GST" i]');
    const hasSizes = !!scope.querySelector?.('[role="group"][aria-label="Select Sizes" i], table[aria-label*="Price and stock" i], [role="table"][aria-label*="Size chart" i], table[aria-label*="Size chart" i]');
    return hasGov && hasSizes;
  }

  function mergeNewUiReports(r1, r2) {
    if (!r2) return r1;
    const mergedResults = { ...(r1.fieldResults || {}) };
    for (const [key, res2] of Object.entries(r2.fieldResults || {})) {
      const res1 = mergedResults[key];
      if (!res1 || res1.status === 'not_found' || res1.status === 'not_in_template') {
        mergedResults[key] = res2;
      }
    }
    const filled = Object.entries(mergedResults).filter(([, v]) => v.status === 'filled').map(([k]) => k);
    const skipped = Object.entries(mergedResults).filter(([, v]) => v.status === 'skipped_non_empty').map(([k]) => k);
    const missing = Object.entries(mergedResults).filter(([, v]) => v.status === 'not_found').map(([k]) => k);
    const ambiguous = Object.entries(mergedResults).filter(([, v]) => v.status === 'ambiguous').map(([k]) => k);
    const failed = Object.entries(mergedResults).filter(([, v]) => ['failed', 'option_not_available', 'verification_failed', 'error', 'unsupported_control'].includes(v.status)).map(([k]) => k);

    return {
      filled,
      skipped,
      missing,
      ambiguous,
      failed,
      sizeReport: r2.sizeReport || r1.sizeReport || null,
      fieldResults: mergedResults,
      ambiguousFieldCandidates: { ...(r1.ambiguousFieldCandidates || {}), ...(r2.ambiguousFieldCandidates || {}) },
      uiVersion: 'new',
    };
  }

  async function fillNewMeeshoCatalog(template, overwriteExisting, scope = document) {
    await waitForFields(scope, 1500);

    // Prepare effective template for New UI without mutating caller's template:
    // New UI uses "Manufacturer Details" / "Packer Details" (mapped to manufacturerAddress / packerAddress)
    // instead of separate Manufacturer Name / Packer Name fields.
    const effectiveTemplate = {
      ...template,
      fields: { ...(template.fields || {}) },
    };
    if (!effectiveTemplate.fields.manufacturerAddress && effectiveTemplate.fields.manufacturerName) {
      effectiveTemplate.fields.manufacturerAddress = effectiveTemplate.fields.manufacturerName;
    }
    if (!effectiveTemplate.fields.packerAddress && effectiveTemplate.fields.packerName) {
      effectiveTemplate.fields.packerAddress = effectiveTemplate.fields.packerName;
    }

    const runSingleTabFill = async (tabTemplate) => {
      const hasNewUiSizeSection = isTab2Visible(scope) || !!findSizeControl(tabTemplate.sizes || [], scope);
      const t = hasNewUiSizeSection ? tabTemplate : { ...tabTemplate, sizes: [] };
      return await fillProductTabLocal(t, overwriteExisting, scope);
    };

    const NEW_UI_ABSENT_LEGACY_KEYS = new Set([
      'manufacturerName', 'packerName', 'importerName', 'importerAddress',
      'manufacturerPincode', 'packerPincode',
    ]);
    const NEW_UI_TAB1_ONLY_KEYS = new Set([
      'netWeight', 'netQuantity', 'genericName', 'fabric', 'fitShape', 'type', 'length',
      'neckCollar', 'patternAndPrint', 'patternType', 'sleeveLength', 'sleeveStyling',
      'surfaceStyling', 'color', 'closure', 'pocketStyle', 'productName', 'styleCode',
    ]);
    const cleanReport = (rep, onlyTab2 = false) => {
      if (!rep || !rep.fieldResults) return rep;
      for (const k of NEW_UI_ABSENT_LEGACY_KEYS) {
        if (rep.fieldResults[k]?.status === 'not_found') {
          rep.fieldResults[k] = { status: 'not_in_template', reason: 'Not applicable in New UI', label: rep.fieldResults[k].label };
        }
      }
      if (onlyTab2) {
        for (const k of NEW_UI_TAB1_ONLY_KEYS) {
          if (rep.fieldResults[k]?.status === 'not_found') {
            rep.fieldResults[k] = { status: 'not_in_template', reason: 'On Tab 1 (Product Details)', label: rep.fieldResults[k].label };
          }
        }
      }
      rep.missing = Object.entries(rep.fieldResults).filter(([, v]) => v.status === 'not_found').map(([k]) => k);
      return rep;
    };

    const wasTab2Already = isTab2Visible(scope) || !!scope.querySelector?.('[role="group"][aria-label="Select Sizes" i]');
    let report1 = await runSingleTabFill(effectiveTemplate);

    // Retry any failed dropdowns once on Tab 1 (e.g. Fabric) before advancing to Tab 2
    if (!wasTab2Already && report1.failed && report1.failed.length > 0) {
      await sleep(250);
      const retryReport = await runSingleTabFill({ ...effectiveTemplate, sizes: [] });
      report1 = mergeNewUiReports(report1, retryReport);
    }

    // If we started on Tab 1, try advancing to Tab 2 ("2 Shipping & Price") automatically
    if (!wasTab2Already) {
      await sleep(300); // Allow React validation state on Tab 1 to settle after autofill
      const nextBtn = Array.from((scope.querySelectorAll ? scope : document).querySelectorAll('button, [role="button"]'))
        .find(b => /^next$/i.test((b.textContent || '').trim()) && !b.disabled && b.getAttribute('aria-disabled') !== 'true');
      const tab2Btn = Array.from((scope.querySelectorAll ? scope : document).querySelectorAll('[role="tab"]'))
        .find(t => /shipping\s*(&|and)?\s*price/i.test(t.textContent || '') && !t.disabled && t.getAttribute('aria-disabled') !== 'true');
      const navTarget = nextBtn || tab2Btn;

      if (navTarget) {
        navTarget.scrollIntoView?.({ block: 'center' });
        navTarget.click();
        const tab2Mounted = await waitForElement(
          () => (scope.querySelector?.('[role="group"][aria-label="Select Sizes" i]') || isTab2Visible(scope)) ? true : null,
          scope,
          6000
        );
        if (tab2Mounted) {
          await sleep(450);
          const report2 = await runSingleTabFill(effectiveTemplate);
          return cleanReport(mergeNewUiReports(report1, report2));
        }
      }
    }

    return cleanReport({ ...report1, uiVersion: 'new' }, wasTab2Already);
  }

  async function fillCatalogItem(cat, template, overwriteExisting) {
    let scope = document;
    if (cat.type === 'tab' && cat.element) {
      simulateClick(cat.element);
      await sleep(600);
      await waitForFields(document, 2500);
      scope = document;
    } else if (cat.type === 'container' && cat.element) {
      const expandBtn = cat.element.querySelector('[aria-expanded="false"]');
      if (expandBtn) {
        simulateClick(expandBtn);
        await sleep(300);
      }
      scope = cat.element;
    }
    const uiVersion = cat.uiVersion || detectMeeshoUIVersion(scope);
    if (uiVersion === 'new') {
      return await fillNewMeeshoCatalog(template, overwriteExisting, scope);
    }
    return await fillProductTabLocal(template, overwriteExisting, scope);
  }

  // ── Fill a single field ────────────────────────────────────────────────────
  // Returns { status, reason, available? }
  async function fillField(fieldKey, el, templateValue, overwriteExisting) {
    const targetEl = resolveInputElement(el);
    if (!targetEl) {
      return { status: 'not_found', reason: 'Target element missing' };
    }
    if (targetEl.disabled || targetEl.getAttribute?.('aria-disabled') === 'true') {
      return { status: 'skipped_non_empty', reason: 'Field is disabled' };
    }
    const currentValue = targetEl.tagName === 'SELECT'
      ? targetEl.options[targetEl.selectedIndex]?.text?.trim() || ''
      : (targetEl.value?.trim() || readCustomDropdownValue(targetEl));

    const hasValue = currentValue && currentValue !== '0' && currentValue !== '' && !isPlaceholderOption(currentValue);

    if (!overwriteExisting && hasValue) {
      return { status: 'skipped_non_empty', reason: `Current value: "${currentValue}"` };
    }

    try {
      if (targetEl.tagName === 'SELECT') {
        const norm = (templateValue || '').toLowerCase().trim();
        let opt = null;

        if (fieldKey === 'netQuantity') {
          const targetNum = parseFloat(norm);
          opt = Array.from(targetEl.options).find(o => {
            if (isPlaceholderOption(o.text)) return false;
            const match = o.text.trim().match(/\b\d+(\.\d+)?\b/);
            return match && parseFloat(match[0]) === targetNum && match[0] === norm;
          }) || Array.from(targetEl.options).find(o => o.value.trim() === norm);
        } else if (fieldKey === 'hsnCode') {
          if (norm && norm !== 'first') {
            opt = Array.from(targetEl.options).find(o => !isPlaceholderOption(o.text) && (o.text.toLowerCase().trim() === norm || o.value.toLowerCase().trim() === norm));
          }
          if (!opt) {
            opt = Array.from(targetEl.options).find(o => !isPlaceholderOption(o.text) && o.text.trim() && !o.disabled);
          }
        } else {
          opt = Array.from(targetEl.options).find(
            o => !isPlaceholderOption(o.text) && (o.text.toLowerCase().trim() === norm || o.value.toLowerCase().trim() === norm)
          );
        }

        if (!opt) {
          const available = Array.from(targetEl.options).map(o => o.text.trim()).filter(t => !isPlaceholderOption(t));
          const reason = (fieldKey === 'hsnCode') ? 'no_valid_options' : 'Option not in select';
          return { status: (fieldKey === 'hsnCode' ? 'failed' : 'option_not_available'), reason, available };
        }

        targetEl.value = opt.value;
        targetEl.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
        return { status: 'filled', reason: 'native_select' };
      }

      if (CUSTOM_DROPDOWN_KEYS.has(fieldKey) ||
        targetEl.getAttribute('role') === 'combobox' ||
        targetEl.getAttribute('role') === 'listbox' ||
        el.getAttribute('role') === 'combobox' ||
        targetEl.getAttribute('aria-haspopup') ||
        el.getAttribute('aria-haspopup')) {
        const dropdownTrigger = (targetEl.getAttribute('role') === 'combobox' || targetEl.getAttribute('aria-haspopup')) ? targetEl : el;
        const result = await fillCustomDropdown(dropdownTrigger, templateValue, fieldKey);
        return {
          status: result.success ? 'filled' : (result.reason === 'option_not_available' ? 'option_not_available' : 'failed'),
          reason: result.reason,
          available: result.available,
        };
      }

      // Text / number / textarea
      const valBefore = targetEl.value !== undefined ? targetEl.value : '';
      const inputEl = setReactInputValue(targetEl, templateValue);

      // Async verification tick allowing React state update / microtasks to settle
      await sleep(60);

      let afterVal = inputEl.value !== undefined ? inputEl.value.trim() : '';

      // If framework reset value (e.g. controlled input re-render), retry typing fallback
      if (afterVal !== String(templateValue).trim() && (inputEl.tagName === 'INPUT' || inputEl.tagName === 'TEXTAREA')) {
        setReactInputValue(inputEl, templateValue);
        await sleep(60);
        afterVal = inputEl.value !== undefined ? inputEl.value.trim() : '';
      }

      const verified = (afterVal === String(templateValue).trim()) || (inputEl.tagName === 'TEXTAREA' && afterVal.length > 0);

      logDiagnostics({
        fieldId: fieldKey,
        targetTag: inputEl.tagName,
        inputType: inputEl.type || 'text',
        sanitizedLabel: getLabel(el) || getLabel(inputEl),
        valueBefore: valBefore,
        valueAfter: afterVal,
        verificationResult: verified ? 'PASS' : 'FAIL',
        reason: verified ? 'text_input' : 'verification_failed',
      });

      if (verified) {
        return { status: 'filled', reason: 'text_input' };
      }
      return { status: 'verification_failed', reason: `Set "${templateValue}", got "${afterVal}"` };

    } catch (err) {
      logDiagnostics({
        fieldId: fieldKey,
        targetTag: targetEl?.tagName || 'UNKNOWN',
        inputType: targetEl?.type || 'UNKNOWN',
        sanitizedLabel: getLabel(el),
        valueBefore: '',
        valueAfter: '',
        verificationResult: 'ERROR',
        reason: err.message,
      });
      return { status: 'error', reason: err.message };
    }
  }

  // ── Fill product tab ───────────────────────────────────────────────────────
  async function fillProductTabLocal(template, overwriteExisting, scope = document) {
    const { detected, ambiguous, ambiguousCandidates } = detectAllFields(scope);

    // Backward-compatible fallback for unmigrated templates
    if (template.fields) {
      if (!template.fields.patternAndPrint && template.fields.pattern) {
        template.fields.patternAndPrint = template.fields.pattern;
      }
      if (!template.fields.patternType && template.fields.pattern) {
        template.fields.patternType = template.fields.pattern;
      }
      if (!template.fields.neckCollar && template.fields.neck) {
        template.fields.neckCollar = template.fields.neck;
      }
    }

    const fieldResults = {};   // key → { status, reason, label }
    const fieldKeys = Object.keys(GLOBAL_FIELD_ALIASES);

    for (const fieldKey of fieldKeys) {
      // Skip legacy keys if modern counterpart is present
      if (fieldKey === 'neck' || fieldKey === 'pattern') continue;

      const label = fieldKeyToLabel(fieldKey);
      const templateValue = template.fields?.[fieldKey];
      const hasTemplateValue = templateValue !== '' && templateValue !== undefined && templateValue !== null;

      if (ambiguous[fieldKey]) {
        const cList = ambiguousCandidates[fieldKey];
        if (hasTemplateValue && cList && cList.length > 0 && ['fabric', 'color', 'type', 'pattern', 'patternType', 'patternAndPrint'].includes(fieldKey)) {
          let anyFilled = false;
          for (const cand of cList) {
            await sleep(80);
            const r = await fillField(fieldKey, cand.el, templateValue, overwriteExisting);
            if (r.status === 'filled') anyFilled = true;
            await sleep(100);
          }
          fieldResults[fieldKey] = { status: anyFilled ? 'filled' : 'failed', label };
          continue;
        }

        fieldResults[fieldKey] = { status: 'ambiguous', reason: `${ambiguous[fieldKey]} matching controls`, label };
        continue;
      }

      if (!hasTemplateValue) {
        // Bug 3: Fabric detected on page but not specified in profile -> report needs_configuration
        if (fieldKey === 'fabric' && detected[fieldKey]) {
          fieldResults[fieldKey] = {
            status: 'needs_configuration',
            reason: 'Fabric detected on page but not specified in profile',
            label
          };
          continue;
        }
        // Bug 1: HSN Code fallback to select first valid option if field is present on form
        if (fieldKey === 'hsnCode' && detected[fieldKey]) {
          const el = detected[fieldKey];
          await sleep(80);
          const result = await fillField(fieldKey, el, '', overwriteExisting);
          fieldResults[fieldKey] = { ...result, label };
          await sleep(100);
          continue;
        }

        fieldResults[fieldKey] = { status: 'not_in_template', reason: 'No saved value', label };
        continue;
      }

      if (!detected[fieldKey]) {
        fieldResults[fieldKey] = { status: 'not_found', reason: 'No matching control on page', label };
        continue;
      }

      const el = detected[fieldKey];
      await sleep(80);
      const result = await fillField(fieldKey, el, templateValue, overwriteExisting);
      fieldResults[fieldKey] = { ...result, label };
      await sleep(100);
    }

    // Size selection (Bug 2: single-select vs multi-select size control)
    let sizeReport = null;
    let sizeControlResult = null;
    const templateSizes = (Array.isArray(template.sizes) && template.sizes.length > 0)
      ? template.sizes
      : (template.fields?.size || template.fields?.sizes)
        ? [{ size: template.fields.size || template.fields.sizes, sizeLabel: template.fields.size || template.fields.sizes }]
        : [];

    if (templateSizes.length > 0) {
      const sizeControl = findSizeControl(templateSizes, scope);
      if (sizeControl) {
        sizeControlResult = await handleSizeControl(sizeControl, templateSizes, overwriteExisting);
        await sleep(250);
      }
      sizeReport = await fillSizeRows(templateSizes, overwriteExisting, scope);
      if (sizeReport) {
        sizeReport.sizeControlFound = !!sizeControl;
        sizeReport.sizeControlFilled = !!sizeControlResult?.success;
        sizeReport.selectedSizes = sizeControlResult?.selectedSizes || [];
      } else if (sizeControlResult?.success) {
        sizeReport = {
          filled: 0,
          skipped: 0,
          unmatched: [],
          domRowsFound: 0,
          matchDetails: [],
          sizeControlFound: true,
          sizeControlFilled: true,
          selectedSizes: sizeControlResult.selectedSizes || [],
        };
      }
    }

    // Build legacy arrays for popup compatibility + new detailed results
    const filled = Object.entries(fieldResults).filter(([, v]) => v.status === 'filled').map(([k]) => k);
    const skipped = Object.entries(fieldResults).filter(([, v]) => v.status === 'skipped_non_empty').map(([k]) => k);
    const missing = Object.entries(fieldResults).filter(([, v]) => v.status === 'not_found').map(([k]) => k);
    const ambiguousKeys = Object.entries(fieldResults).filter(([, v]) => v.status === 'ambiguous').map(([k]) => k);
    const failed = Object.entries(fieldResults).filter(([, v]) => ['failed', 'option_not_available', 'verification_failed', 'error', 'unsupported_control'].includes(v.status)).map(([k]) => k);

    return { filled, skipped, missing, ambiguous: ambiguousKeys, failed, sizeReport, fieldResults, ambiguousFieldCandidates: ambiguousCandidates || {} };
  }

  // ── Dynamic Size Row Waiting ───────────────────────────────────────────────
  async function waitForDynamicSizeRows(intendedSizes, timeoutMs = 3500, scope = document) {
    if (!intendedSizes || intendedSizes.length === 0) return detectSizeRows(scope);

    const templateMap = buildTemplateSizeMap(intendedSizes);
    const startTime = Date.now();
    const isNewUi = detectMeeshoUIVersion(scope) === 'new';

    const hasAllIntendedRows = (rows) => {
      const matched = rows.filter(r => matchSizeLabel(r.sizeLabel, templateMap));
      if (isNewUi) {
        const uniqueSizes = new Set(matched.map(r => normalizeSizeLabel(r.sizeLabel)));
        const hasChartTable = !!scope.querySelector?.('[role="table"][aria-label*="Size chart" i], table[aria-label*="Size chart" i]');
        const minRows = hasChartTable ? intendedSizes.length * 2 : intendedSizes.length;
        return uniqueSizes.size >= intendedSizes.length && matched.length >= minRows;
      }
      return matched.length >= intendedSizes.length && rows.length > 0;
    };

    // Check immediately
    const initialRows = detectSizeRows(scope);
    if (hasAllIntendedRows(initialRows)) {
      return initialRows;
    }

    return new Promise(resolve => {
      let resolved = false;
      let timer = null;
      let obs = null;

      const finish = () => {
        if (resolved) return;
        resolved = true;
        if (timer) clearInterval(timer);
        if (obs) obs.disconnect();
        resolve(detectSizeRows(scope));
      };

      const checkCondition = () => {
        const rows = detectSizeRows(scope);
        if (hasAllIntendedRows(rows)) {
          finish();
          return true;
        }
        if (Date.now() - startTime >= timeoutMs) {
          finish();
          return true;
        }
        return false;
      };

      try {
        obs = new MutationObserver(() => {
          checkCondition();
        });
        obs.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style', 'aria-expanded', 'aria-checked', 'disabled'] });
      } catch (_) { }

      timer = setInterval(() => {
        checkCondition();
      }, 100);
    });
  }

  // ── Fill a single measurement control within a size row ─────────────────────
  async function fillSizeControl(ctrl, targetVal, fieldKey, overwriteExisting, sizeLabel) {
    if (!ctrl || targetVal === '' || targetVal === undefined || targetVal === null) {
      return { filled: false, skipped: false, reason: 'no_target_value' };
    }

    const curVal = readControlValue(ctrl);
    const hasCurVal = curVal && curVal !== '0' && curVal !== '' && !isPlaceholderOption(curVal);

    if (!overwriteExisting && hasCurVal) {
      logSizeDiagnostics({
        domSizeLabel: sizeLabel,
        field: fieldKey,
        controlType: ctrl.tagName ? ctrl.tagName.toLowerCase() : 'unknown',
        targetValue: targetVal,
        valueBefore: curVal,
        valueAfter: curVal,
        result: 'SKIPPED',
        reason: 'skipped_non_empty',
      });
      return { filled: false, skipped: true, reason: 'skipped_non_empty' };
    }

    const isCustomDropdown = (
      ctrl.getAttribute?.('role') === 'combobox' ||
      ctrl.getAttribute?.('aria-haspopup') ||
      ctrl.classList?.contains('custom-dropdown-trigger') ||
      ctrl.classList?.contains('MuiSelect-select') ||
      ctrl.readOnly ||
      !!ctrl.closest?.('[role="combobox"], [aria-haspopup], [class*="select" i], [class*="dropdown" i]')
    );

    if (isCustomDropdown) {
      logSizeDiagnostics({
        domSizeLabel: sizeLabel,
        field: fieldKey,
        controlType: 'custom_dropdown',
        targetValue: targetVal,
        valueBefore: curVal,
        result: 'OPENING',
        reason: 'dropdown_trigger_clicked',
      });
      const ddResult = await fillCustomDropdown(ctrl, targetVal, fieldKey);
      let afterVal = readControlValue(ctrl);
      let verified = ddResult.success;

      // Fallback: If dropdown fill failed and there is an editable input, try typing directly
      if (!verified && (ctrl.tagName === 'INPUT' || ctrl.querySelector?.('input'))) {
        const inp = ctrl.tagName === 'INPUT' ? ctrl : ctrl.querySelector('input');
        if (inp && !inp.readOnly) {
          setReactInputValue(inp, String(targetVal));
          await sleep(60);
          afterVal = readControlValue(inp);
          verified = (afterVal === String(targetVal).trim());
        }
      }

      logSizeDiagnostics({
        domSizeLabel: sizeLabel,
        field: fieldKey,
        controlType: 'custom_dropdown',
        targetValue: targetVal,
        valueBefore: curVal,
        valueAfter: afterVal,
        result: verified ? 'PASS' : 'FAIL',
        reason: verified ? 'dropdown_verified' : (ddResult.reason || 'dropdown_failed'),
      });
      return { filled: verified, skipped: false, reason: verified ? 'dropdown_verified' : ddResult.reason };
    }

    if (ctrl.tagName === 'SELECT') {
      const norm = String(targetVal).toLowerCase().trim();
      const normDigits = (String(targetVal).match(/\d+(?:\.\d+)?/) || [])[0];
      const opt = Array.from(ctrl.options).find(o => !isPlaceholderOption(o.text) && (
        o.text.toLowerCase().trim() === norm ||
        o.value.toLowerCase().trim() === norm ||
        normalizeLabel(o.text) === normalizeLabel(norm) ||
        (normDigits && (o.text.match(/\d+(?:\.\d+)?/) || [])[0] === normDigits)
      ));
      if (opt) {
        ctrl.value = opt.value;
        ctrl.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
        logSizeDiagnostics({
          domSizeLabel: sizeLabel,
          field: fieldKey,
          controlType: 'native_select',
          targetValue: targetVal,
          valueBefore: curVal,
          valueAfter: opt.text,
          result: 'PASS',
          reason: 'native_select_verified',
        });
        return { filled: true, skipped: false, reason: 'native_select' };
      } else {
        logSizeDiagnostics({
          domSizeLabel: sizeLabel,
          field: fieldKey,
          controlType: 'native_select',
          targetValue: targetVal,
          valueBefore: curVal,
          result: 'FAIL',
          reason: 'option_not_found',
        });
        return { filled: false, skipped: false, reason: 'option_not_found' };
      }
    }

    // Native text / number input
    const inputEl = setReactInputValue(ctrl, String(targetVal));
    await sleep(60);
    let afterVal = inputEl.value !== undefined ? inputEl.value.trim() : '';

    if (afterVal !== String(targetVal).trim() && (inputEl.tagName === 'INPUT' || inputEl.tagName === 'TEXTAREA')) {
      setReactInputValue(inputEl, String(targetVal));
      await sleep(60);
      afterVal = inputEl.value !== undefined ? inputEl.value.trim() : '';
    }

    const verified = (afterVal === String(targetVal).trim());
    logSizeDiagnostics({
      domSizeLabel: sizeLabel,
      field: fieldKey,
      controlType: 'native_input',
      targetValue: targetVal,
      valueBefore: curVal,
      valueAfter: afterVal,
      result: verified ? 'PASS' : 'FAIL',
      reason: verified ? `${fieldKey}_verified` : `verify_failed_got_${afterVal}`,
    });

    return { filled: verified, skipped: false, reason: verified ? 'input_verified' : 'verification_failed' };
  }

  // ── Size-row fill ──────────────────────────────────────────────────────────
  async function fillSizeRows(templateSizes, overwriteExisting, scope = document) {
    // 1. Wait for dynamic size rows to appear if sizes were selected asynchronously
    const domRows = await waitForDynamicSizeRows(templateSizes, 3000, scope);
    if (!domRows.length) return { filled: 0, skipped: 0, unmatched: [], domRowsFound: 0, matchDetails: [] };

    const templateMap = buildTemplateSizeMap(templateSizes);
    const availableTemplateSizes = (templateSizes || []).map(s => s.size || s.sizeLabel).filter(Boolean);

    console.log('[MeeshoAutoFill Diagnostics] Template sizes for matching:', availableTemplateSizes.map(l => ({
      label: l,
      normalized: normalizeSizeLabel(l)
    })));

    let filled = 0, skipped = 0;
    const unmatched = [];
    const matchDetails = [];

    for (const row of domRows) {
      const rawLabel = sanitizeSizeText(row.sizeLabel || '');
      const normDom = normalizeSizeLabel(rawLabel);

      logSizeDiagnostics({
        domSizeLabel: rawLabel,
        normDomLabel: normDom,
        result: 'DETECTED',
        reason: row.isSingleSizeLayout ? 'single_size_layout' : 'table_grid_row',
      });

      if (isInvalidSizeLabel(rawLabel)) {
        matchDetails.push({ sizeLabel: rawLabel, matched: false, reason: 'Header / invalid label ignored' });
        continue;
      }

      const entry = matchSizeLabel(rawLabel, templateMap);

      if (!entry) {
        const reason = `Page size "${rawLabel}" (normalized: "${normDom}") did not match any template size (available in template: ${availableTemplateSizes.join(', ') || 'none'})`;
        unmatched.push({ sizeLabel: rawLabel, reason });
        matchDetails.push({ sizeLabel: rawLabel, matched: false, reason });
        logSizeDiagnostics({
          domSizeLabel: rawLabel,
          normDomLabel: normDom,
          result: 'UNMATCHED',
          reason,
        });
        continue;
      }

      matchDetails.push({ sizeLabel: rawLabel, matched: true, templateSize: entry.size || entry.sizeLabel });

      // 1. If row has a checkbox and it's not checked, check it and wait 150ms for React to mount/enable fields
      const checkbox = row.checkboxEl || (row.rowEl ? row.rowEl.querySelector('input[type="checkbox"], [role="checkbox"]') : null);
      if (checkbox) {
        const isChecked = checkbox.checked || checkbox.getAttribute?.('aria-checked') === 'true';
        if (!isChecked) {
          checkbox.click();
          checkbox.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
          await sleep(150);
        }
      }

      // 2. Refresh row controls if rowEl exists, while PRESERVING coordinate-detected fields
      const refreshed = row.rowEl ? findRowControls(row.rowEl) : null;
      const controls = {
        ...row,
        fields: {
          ...(row.fields || {}),
        },
        inventoryEl: refreshed?.inventoryEl || row.inventoryEl,
        chestSizeEl: refreshed?.chestSizeEl || row.chestSizeEl,
        bustSizeEl: refreshed?.bustSizeEl || row.bustSizeEl,
        lengthSizeEl: refreshed?.lengthSizeEl || row.lengthSizeEl,
        hipSizeEl: refreshed?.hipSizeEl || row.hipSizeEl,
        shoulderSizeEl: refreshed?.shoulderSizeEl || row.shoulderSizeEl,
        waistSizeEl: refreshed?.waistSizeEl || row.waistSizeEl,
        weightEl: refreshed?.weightEl || row.weightEl,
        weightKgEl: refreshed?.weightKgEl || row.weightKgEl,
      };
      if (refreshed?.fields) {
        for (const [k, v] of Object.entries(refreshed.fields)) {
          if (v) controls.fields[k] = v;
        }
      }

      // 3. Fill every measurement field for this row independently
      const measurementFields = [
        'inventory',
        'meeshoPrice',
        'returnDiscount',
        'mrp',
        'skuId',
        'chestSize',
        'bustSize',
        'lengthSize',
        'hipSize',
        'shoulderSize',
        'waistSize',
        'weightKg',
      ];

      const filledControlsInRow = new Set();

      for (const fieldKey of measurementFields) {
        let targetVal = entry[fieldKey];
        if ((targetVal === undefined || targetVal === '' || targetVal === null) && fieldKey === 'weightKg') {
          targetVal = entry.kidsWeightKg;
        }
        if ((targetVal === undefined || targetVal === '' || targetVal === null) && fieldKey === 'chestSize') {
          targetVal = entry.bustSize;
        }
        if ((targetVal === undefined || targetVal === '' || targetVal === null) && fieldKey === 'bustSize') {
          targetVal = entry.chestSize;
        }

        if (targetVal === undefined || targetVal === null || targetVal === '') {
          continue; // No value configured for this measurement
        }

        let ctrl = controls.fields?.[fieldKey] || controls[fieldKey + 'El'] || (fieldKey === 'weightKg' ? controls.weightEl : null);

        // Fallback for chestSize <-> bustSize in DOM controls
        if (!ctrl && fieldKey === 'chestSize') {
          ctrl = controls.fields?.bustSize || controls.bustSizeEl;
        }
        if (!ctrl && fieldKey === 'bustSize') {
          ctrl = controls.fields?.chestSize || controls.chestSizeEl;
        }

        if (!ctrl) {
          logSizeDiagnostics({
            domSizeLabel: rawLabel,
            normDomLabel: normDom,
            templateSizeLabel: entry.size || entry.sizeLabel,
            field: fieldKey,
            targetValue: targetVal,
            result: 'NOT_FOUND',
            reason: `control_not_found_in_row_${rawLabel}`,
          });
          continue;
        }

        // Avoid filling the exact same physical control twice in one row
        if (filledControlsInRow.has(ctrl)) {
          continue;
        }

        const res = await fillSizeControl(ctrl, targetVal, fieldKey, overwriteExisting, rawLabel);
        if (res.filled) {
          filled++;
          filledControlsInRow.add(ctrl);
        } else if (res.skipped) {
          skipped++;
        }
        await sleep(30);
      }

      await sleep(50);
    }

    return { filled, skipped, unmatched, domRowsFound: domRows.length, matchDetails };
  }

  // ── Field key → human label ────────────────────────────────────────────────
  const KEY_LABELS = {
    gst: 'GST',
    netWeight: 'Net Weight',
    hsnCode: 'HSN Code',
    netQuantity: 'Net Quantity',
    genericName: 'Generic Name',
    countryOfOrigin: 'Country of Origin',
    fabric: 'Fabric',
    manufacturerAddress: 'Manufacturer Address',
    manufacturerPincode: 'Manufacturer Pincode',
    fitShape: 'Fit/Shape',
    type: 'Type',
    length: 'Length',
    neckCollar: 'Neck/Collar',
    patternAndPrint: 'Pattern and Print',
    patternType: 'Pattern Type',
    sleeveLength: 'Sleeve Length',
    sleeveStyling: 'Sleeve Styling',
    surfaceStyling: 'Surface Styling',
    color: 'Color',
    closure: 'Closure',
    pocketStyle: 'Pocket Style',
    productName: 'Product Name',
    styleCode: 'Style Code',
    manufacturerName: 'Manufacturer Name',
    packerName: 'Packer Name',
    packerAddress: 'Packer Address',
    packerPincode: 'Packer Pincode',
    importerName: 'Importer Name',
    importerAddress: 'Importer Address',
    neck: 'Neck (Legacy)',
    pattern: 'Pattern (Legacy)',
  };
  function fieldKeyToLabel(key) { return KEY_LABELS[key] || key; }

  // ── Form presence check ────────────────────────────────────────────────────
  function isFormPresent() {
    if (detectMeeshoUIVersion() === 'new') return true;
    if (document.querySelector('[class*="catalog"], [class*="Catalog"], form')) return true;
    const cats = detectCatalogs();
    if (cats.length > 1) return true;
    const { detected } = detectAllFields();
    return Object.keys(detected).length >= 2;
  }

  // ── Message handler ────────────────────────────────────────────────────────
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    const { type, payload } = message;

    if (type === 'PING') {
      const catalogs = getCatalogList();
      sendResponse({ alive: true, formPresent: isFormPresent(), uiVersion: detectMeeshoUIVersion(), url: location.href, catalogs });
      return true;
    }

    if (type === 'GET_CATALOGS') {
      sendResponse({ catalogs: getCatalogList() });
      return true;
    }

    if (type === 'CAPTURE_FORM') {
      (async () => {
        try {
          const { catalogIndex } = payload || {};
          if (catalogIndex === 'all') {
            const all = await captureAllCatalogs();
            sendResponse({ success: true, catalogs: all, ...all[0] });
          } else {
            const result = await captureCatalogForm(catalogIndex);
            sendResponse(result);
          }
        } catch (e) {
          sendResponse({ error: e.message, fields: {}, sizes: [] });
        }
      })();
      return true;
    }

    if (type === 'AUTOFILL') {
      (async () => {
        try {
          const { template, overwriteExisting = false, catalogSelection = 'all' } = payload || {};
          let catalogs = detectCatalogs();
          let reports = [];

          if (catalogSelection === 'force_all') {
            if (catalogs.length <= 1) {
              const numbered = detectNumberedProducts();
              if (numbered.length > 1) {
                catalogs = numbered;
              } else {
                const actionCards = detectProductActionCards();
                if (actionCards.length > 1) {
                  catalogs = actionCards;
                }
              }
            }
          }

          if (catalogSelection !== undefined && catalogSelection !== null && catalogSelection !== 'all' && catalogSelection !== 'force_all') {
            const targetIdx = parseInt(catalogSelection, 10);
            let targetCat = catalogs[targetIdx];
            if (!targetCat) {
              const byNum = detectNumberedProducts();
              targetCat = byNum[targetIdx] || catalogs[0];
            }
            if (targetCat) {
              const r = await fillCatalogItem(targetCat, template, overwriteExisting);
              reports.push({ tabIndex: targetCat.index, tabLabel: targetCat.label, report: r });
            }
          } else {
            for (let i = 0; i < catalogs.length; i++) {
              const cat = catalogs[i];
              const r = await fillCatalogItem(cat, template, overwriteExisting);
              reports.push({ tabIndex: cat.index, tabLabel: cat.label, report: r });
              await sleep(300);
            }
          }
          sendResponse({ success: true, reports });
        } catch (e) {
          sendResponse({ success: false, error: e.message });
        }
      })();
      return true;
    }

    if (type === 'RESOLVE_AMBIGUOUS_FIELD') {
      (async () => {
        try {
          const { fieldKey, candidateIndex, templateValue, overwriteExisting = true } = payload;
          const candidates = lastDetectionState.ambiguousCandidates?.[fieldKey];
          if (candidates && candidates[candidateIndex]) {
            const targetEl = candidates[candidateIndex].el;
            const result = await fillField(fieldKey, targetEl, templateValue, overwriteExisting);
            sendResponse({ success: true, result });
          } else {
            sendResponse({ success: false, reason: 'candidate_not_found' });
          }
        } catch (e) {
          sendResponse({ success: false, error: e.message });
        }
      })();
      return true;
    }

    if (type === 'GET_DRAFT') {
      sendResponse({ draft: draftData });
      return true;
    }
  });

  // ── Initialize ─────────────────────────────────────────────────────────────
  attachListeners();
  startObserver();
})();
