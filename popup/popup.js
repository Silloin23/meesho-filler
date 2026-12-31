// popup/popup.js
// Main popup logic. Handles all UI interactions.
// Communicates with content script via chrome.tabs.sendMessage.

'use strict';

// ─── Field key -> readable label map ─────────────────────────────────────────
const FIELD_LABELS = {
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
  neck: 'Neck',
  pattern: 'Pattern',
};

const GLOBAL_FIELD_KEYS = Object.keys(FIELD_LABELS);

// ─── Storage helpers (inline to avoid module import issues in popup) ──────────

const SCHEMA_VERSION = 3;

const STORAGE_KEYS = {
  TEMPLATES: 'mca_templates',
  DRAFT: 'mca_draft',
  SCHEMA_VERSION: 'mca_schema_version',
};

function generateId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 9);
}

function migrateTemplate(t) {
  const fields = { ...(t.fields || {}) };
  for (const key of GLOBAL_FIELD_KEYS) {
    if (!(key in fields)) fields[key] = '';
  }
  // Backward compatibility: map legacy pattern and neck if present
  if (t.fields?.pattern) {
    if (!fields.patternType) fields.patternType = t.fields.pattern;
    if (!fields.patternAndPrint) fields.patternAndPrint = t.fields.pattern;
  }
  if (t.fields?.neck && !fields.neckCollar) {
    fields.neckCollar = t.fields.neck;
  }
  if (fields.patternType && !fields.pattern) fields.pattern = fields.patternType;
  if (fields.neckCollar && !fields.neck) fields.neck = fields.neckCollar;

  const sizes = Array.isArray(t.sizes) ? t.sizes.map(s => {
    const rawLabel = (s.size || s.sizeLabel || '')
      .replace(/[\u200B-\u200D\uFEFF]/g, '')
      .replace(/\u00A0/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const wt = (s.weightKg !== undefined && s.weightKg !== '')
      ? String(s.weightKg).trim()
      : (s.kidsWeightKg !== undefined ? String(s.kidsWeightKg).trim() : '');
    const chest = (s.chestSize !== undefined && s.chestSize !== '')
      ? String(s.chestSize).trim()
      : (s.bustSize !== undefined ? String(s.bustSize).trim() : '');
    const bust = (s.bustSize !== undefined && s.bustSize !== '')
      ? String(s.bustSize).trim()
      : (s.chestSize !== undefined ? String(s.chestSize).trim() : '');
    return {
      size: rawLabel,
      sizeLabel: rawLabel,
      inventory: s.inventory !== undefined ? String(s.inventory).trim() : '',
      meeshoPrice: s.meeshoPrice !== undefined ? String(s.meeshoPrice).trim() : '',
      returnDiscount: s.returnDiscount !== undefined ? String(s.returnDiscount).trim() : '',
      mrp: s.mrp !== undefined ? String(s.mrp).trim() : '',
      skuId: s.skuId !== undefined ? String(s.skuId).trim() : '',
      chestSize: chest,
      bustSize: bust,
      lengthSize: s.lengthSize !== undefined ? String(s.lengthSize).trim() : '',
      hipSize: s.hipSize !== undefined ? String(s.hipSize).trim() : '',
      shoulderSize: s.shoulderSize !== undefined ? String(s.shoulderSize).trim() : '',
      waistSize: s.waistSize !== undefined ? String(s.waistSize).trim() : '',
      weightKg: wt,
      kidsWeightKg: wt,
    };
  }).filter(s => (s.size || s.sizeLabel).length > 0) : [];
  return {
    id: t.id || generateId(),
    name: (t.name || 'Untitled Template').replace(/[\u200B-\u200D\uFEFF]/g, '').trim(),
    categoryLabel: t.categoryLabel || '',
    fields,
    sizes,
    createdAt: t.createdAt || new Date().toISOString(),
    updatedAt: t.updatedAt || new Date().toISOString(),
  };
}

async function getAllTemplates() {
  return new Promise((resolve) => {
    chrome.storage.local.get(STORAGE_KEYS.TEMPLATES, (items) => {
      const root = items[STORAGE_KEYS.TEMPLATES];
      if (!root || !Array.isArray(root.templates)) {
        resolve([]);
      } else {
        const migrated = root.templates.map(migrateTemplate);
        resolve(migrated);
      }
    });
  });
}

async function saveTemplateToStorage(template) {
  const templates = await getAllTemplates();
  const idx = templates.findIndex((t) => t.id === template.id);
  const now = new Date().toISOString();
  const prepared = migrateTemplate(template);
  if (idx >= 0) {
    templates[idx] = { ...prepared, updatedAt: now };
  } else {
    templates.push({ ...prepared, createdAt: now, updatedAt: now });
  }
  return new Promise((resolve) => {
    chrome.storage.local.set(
      { [STORAGE_KEYS.TEMPLATES]: { schemaVersion: SCHEMA_VERSION, templates } },
      resolve
    );
  });
}

async function deleteTemplateFromStorage(id) {
  const templates = await getAllTemplates();
  const filtered = templates.filter((t) => t.id !== id);
  return new Promise((resolve) => {
    chrome.storage.local.set(
      { [STORAGE_KEYS.TEMPLATES]: { schemaVersion: SCHEMA_VERSION, templates: filtered } },
      resolve
    );
  });
}

async function getDraftFromStorage() {
  return new Promise((resolve) => {
    chrome.storage.local.get(STORAGE_KEYS.DRAFT, (items) => {
      resolve(items[STORAGE_KEYS.DRAFT] || null);
    });
  });
}

async function clearDraftFromStorage() {
  return new Promise((resolve) => {
    chrome.storage.local.remove(STORAGE_KEYS.DRAFT, resolve);
  });
}

// ─── Utilities ────────────────────────────────────────────────────────────────

function esc(str) {
  return String(str)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function formatDate(iso) {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  } catch { return iso; }
}

let toastTimer = null;
function showToast(msg, type = 'ok') {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.className = 'toast show toast-' + type;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.classList.remove('show'); }, 2800);
}

function setStatus(text, type = 'idle') {
  const el = document.getElementById('statusBadge');
  el.textContent = text;
  el.className = 'status-badge status-' + type;
}

function showBanner(msg, visible = true) {
  const banner = document.getElementById('pageBanner');
  const bannerText = document.getElementById('pageBannerText');
  if (visible) {
    bannerText.textContent = msg;
    banner.classList.remove('hidden');
  } else {
    banner.classList.add('hidden');
  }
}

// ─── Tab switching ────────────────────────────────────────────────────────────

document.querySelectorAll('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
    document.querySelectorAll('.tab-content').forEach((c) => c.classList.add('hidden'));
    btn.classList.add('active');
    const tabId = 'tabContent' + btn.dataset.tab.charAt(0).toUpperCase() + btn.dataset.tab.slice(1);
    document.getElementById(tabId)?.classList.remove('hidden');
  });
});

// ─── Page / form detection ────────────────────────────────────────────────────

let activeTabId = null;
let detectedCatalogs = [];
let selectedCatalogIndex = 'all';

function updateCatalogSelectorUI() {
  const section = document.getElementById('catalogSection');
  const select = document.getElementById('catalogSelect');
  const badge = document.getElementById('catalogCountBadge');

  if (!section || !select) return;

  const count = (detectedCatalogs && detectedCatalogs.length) || 1;
  if (badge) badge.textContent = count > 1 ? `${count} Detected` : '1 Detected';

  const previousVal = selectedCatalogIndex || select.value || 'all';
  select.innerHTML = '';

  if (count > 1) {
    const allOpt = document.createElement('option');
    allOpt.value = 'all';
    allOpt.textContent = `⚡ All Catalogs / Products (${count})`;
    select.appendChild(allOpt);

    for (const cat of detectedCatalogs) {
      const opt = document.createElement('option');
      opt.value = String(cat.index);
      opt.textContent = cat.label || `Catalog ${cat.index + 1}`;
      select.appendChild(opt);
    }
  } else {
    const curOpt = document.createElement('option');
    curOpt.value = 'all';
    curOpt.textContent = 'Current Catalog';
    select.appendChild(curOpt);

    const forceAllOpt = document.createElement('option');
    forceAllOpt.value = 'force_all';
    forceAllOpt.textContent = '⚡ Fill All Products / Variants';
    select.appendChild(forceAllOpt);

    for (let i = 0; i < 5; i++) {
      const opt = document.createElement('option');
      opt.value = String(i);
      opt.textContent = `Product ${i + 1}`;
      select.appendChild(opt);
    }
  }

  if (previousVal && Array.from(select.options).some(o => o.value === String(previousVal))) {
    select.value = previousVal;
    selectedCatalogIndex = previousVal;
  } else {
    select.value = 'all';
    selectedCatalogIndex = 'all';
  }

  updateActionButtonsText();
}

function updateActionButtonsText() {
  const btnAutofillText = document.getElementById('btnAutofillText');
  const btnSaveText = document.getElementById('btnSaveCatalogText');

  if (!detectedCatalogs || detectedCatalogs.length <= 1) {
    if (selectedCatalogIndex === 'force_all') {
      if (btnAutofillText) btnAutofillText.textContent = 'Auto Fill All Products';
      if (btnSaveText) btnSaveText.textContent = 'Save All Products';
    } else if (selectedCatalogIndex !== 'all') {
      const pNum = parseInt(selectedCatalogIndex, 10) + 1;
      if (btnAutofillText) btnAutofillText.textContent = `Auto Fill Product ${pNum}`;
      if (btnSaveText) btnSaveText.textContent = `Save Product ${pNum}`;
    } else {
      if (btnAutofillText) btnAutofillText.textContent = 'Auto Fill Catalog';
      if (btnSaveText) btnSaveText.textContent = 'Save Current Catalog';
    }
    return;
  }

  if (selectedCatalogIndex === 'all' || selectedCatalogIndex === 'force_all') {
    if (btnAutofillText) btnAutofillText.textContent = `Auto Fill All Catalogs (${detectedCatalogs.length})`;
    if (btnSaveText) btnSaveText.textContent = 'Save Current Catalog';
  } else {
    const cat = detectedCatalogs.find(c => String(c.index) === String(selectedCatalogIndex));
    const label = cat ? cat.label : `Catalog ${parseInt(selectedCatalogIndex, 10) + 1}`;
    if (btnAutofillText) btnAutofillText.textContent = `Auto Fill ${label}`;
    if (btnSaveText) btnSaveText.textContent = `Save ${label}`;
  }
}

document.getElementById('catalogSelect')?.addEventListener('change', (e) => {
  selectedCatalogIndex = e.target.value;
  updateActionButtonsText();
});

document.getElementById('btnRescanCatalogs')?.addEventListener('click', async () => {
  if (!activeTabId) {
    showToast('No active tab', 'err');
    return;
  }
  const badge = document.getElementById('catalogCountBadge');
  if (badge) badge.textContent = 'Scanning…';
  chrome.tabs.sendMessage(activeTabId, { type: 'GET_CATALOGS' }, (resp) => {
    if (chrome.runtime.lastError || !resp || !resp.catalogs) {
      showToast('Could not rescan. Make sure Meesho page is loaded.', 'err');
      if (badge) badge.textContent = '1 Detected';
      return;
    }
    detectedCatalogs = resp.catalogs;
    updateCatalogSelectorUI();
    const count = detectedCatalogs.length;
    showToast(count > 1 ? `Found ${count} catalogs/products!` : 'Found 1 catalog.', 'ok');
  });
});

async function detectActivePage() {
  return new Promise((resolve) => {
    function pingTab(targetTab) {
      chrome.tabs.sendMessage(targetTab.id, { type: 'PING' }, (resp) => {
        if (chrome.runtime.lastError || !resp) {
          if (chrome.scripting && chrome.scripting.executeScript) {
            chrome.scripting.executeScript(
              {
                target: { tabId: targetTab.id },
                files: ['content/content.js']
              },
              () => {
                if (chrome.runtime.lastError) {
                  showBanner('⚠️ Please refresh the Meesho page (F5 or Ctrl+R).', true);
                  setStatus('Not Ready', 'warn');
                  resolve({ isMeesho: true, formPresent: false });
                  return;
                }
                setTimeout(() => {
                  chrome.tabs.sendMessage(targetTab.id, { type: 'PING' }, (reResp) => {
                    if (reResp && reResp.alive) {
                      if (!reResp.formPresent) {
                        showBanner('ℹ️ Meesho page detected but no catalog form found.', true);
                        setStatus('No Form', 'warn');
                      } else {
                        showBanner(null, false);
                        setStatus('Form Detected', 'ok');
                      }
                      if (reResp.catalogs && reResp.catalogs.length > 0) {
                        detectedCatalogs = reResp.catalogs;
                        updateCatalogSelectorUI();
                      }
                      resolve({ isMeesho: true, formPresent: reResp.formPresent });
                    } else {
                      showBanner('⚠️ Please refresh the Meesho page (F5 or Ctrl+R).', true);
                      setStatus('Not Ready', 'warn');
                      resolve({ isMeesho: true, formPresent: false });
                    }
                  });
                }, 150);
              }
            );
            return;
          }
          showBanner('⚠️ Content script not ready. Try refreshing the page.', true);
          setStatus('Not Ready', 'warn');
          resolve({ isMeesho: true, formPresent: false });
          return;
        }
        if (!resp.formPresent) {
          showBanner('ℹ️ Meesho page detected but no catalog form found.', true);
          setStatus('No Form', 'warn');
        } else {
          showBanner(null, false);
          setStatus('Form Detected', 'ok');
        }

        if (resp.catalogs && resp.catalogs.length > 0) {
          detectedCatalogs = resp.catalogs;
          updateCatalogSelectorUI();
        }

        resolve({ isMeesho: true, formPresent: resp.formPresent });
      });
    }

    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      let tab = tabs && tabs[0] ? tabs[0] : null;
      let url = tab?.url || '';
      let isMeesho = url.includes('supplier.meesho.com') || url.includes('meesho-react-form.html') || url.startsWith('file:') || url.includes('localhost') || url.includes('127.0.0.1');

      if (!isMeesho) {
        chrome.tabs.query({ url: ['*://supplier.meesho.com/*', '*://*.meesho.com/*'] }, (otherTabs) => {
          if (otherTabs && otherTabs.length > 0) {
            tab = otherTabs[0];
            activeTabId = tab.id;
            pingTab(tab);
            return;
          }
          showBanner('⚠️ Not a Meesho Supplier Panel page.', true);
          setStatus('Not Meesho', 'warn');
          resolve({ isMeesho: false, formPresent: false });
        });
        return;
      }

      activeTabId = tab.id;
      pingTab(tab);
    });
  });
}

// ─── Template selector ────────────────────────────────────────────────────────

let allTemplates = [];
let selectedTemplate = null;

async function loadTemplatesIntoUI(preferredId) {
  allTemplates = await getAllTemplates();
  const select = document.getElementById('templateSelect');
  const noHint = document.getElementById('noTemplatesHint');

  let targetId = preferredId || selectedTemplate?.id || select.value;
  if (!targetId) {
    try {
      const stored = await new Promise((res) => chrome.storage.local.get('lastSelectedTemplateId', res));
      if (stored?.lastSelectedTemplateId) {
        targetId = stored.lastSelectedTemplateId;
      }
    } catch (_) {}
  }

  // Clear except first placeholder option
  while (select.options.length > 1) select.remove(1);

  if (allTemplates.length === 0) {
    noHint.classList.remove('hidden');
    selectedTemplate = null;
    renderTemplatePreview(null);
  } else {
    noHint.classList.add('hidden');
    for (const t of allTemplates) {
      const opt = document.createElement('option');
      opt.value = t.id;
      opt.textContent = t.name;
      select.appendChild(opt);
    }
    if (targetId && allTemplates.some(t => t.id === targetId)) {
      select.value = targetId;
      selectedTemplate = allTemplates.find(t => t.id === targetId) || null;
    } else if (allTemplates.length > 0 && !targetId) {
      select.value = allTemplates[0].id;
      selectedTemplate = allTemplates[0];
    } else {
      selectedTemplate = null;
    }
    if (selectedTemplate) {
      chrome.storage.local.set({ lastSelectedTemplateId: selectedTemplate.id });
    }
    renderTemplatePreview(selectedTemplate);
  }
  document.getElementById('btnAutofill').disabled = !selectedTemplate;
}

document.getElementById('templateSelect').addEventListener('change', (e) => {
  const id = e.target.value;
  selectedTemplate = allTemplates.find((t) => t.id === id) || null;
  if (selectedTemplate) {
    chrome.storage.local.set({ lastSelectedTemplateId: selectedTemplate.id });
  }
  renderTemplatePreview(selectedTemplate);
  document.getElementById('btnAutofill').disabled = !selectedTemplate;
});

function renderTemplatePreview(template) {
  const card = document.getElementById('templatePreview');
  if (!template) { card.classList.add('hidden'); return; }

  document.getElementById('previewName').textContent = template.name;
  document.getElementById('previewDate').textContent = 'Updated: ' + formatDate(template.updatedAt);

  const fieldsEl = document.getElementById('previewFields');
  fieldsEl.innerHTML = '';
  for (const [key, label] of Object.entries(FIELD_LABELS)) {
    const val = template.fields?.[key];
    const isEmpty = val === '' || val === undefined || val === null;
    fieldsEl.innerHTML += `
      <div class="preview-field">
        <span class="preview-field-key">${esc(label)}</span>
        <span class="preview-field-val ${isEmpty ? 'preview-field-empty' : ''}">${isEmpty ? '—' : esc(String(val))}</span>
      </div>`;
  }

  const sizesEl = document.getElementById('previewSizes');
  if (template.sizes && template.sizes.length > 0) {
    let html = '<div class="preview-sizes-title">Size Measurements & Inventory</div><div style="display:flex;flex-direction:column;gap:4px;font-size:11px;margin-top:4px;">';
    for (const s of template.sizes) {
      const details = [];
      if (s.inventory) details.push(`Inv: ${esc(s.inventory)}`);
      if (s.meeshoPrice) details.push(`Price: ₹${esc(s.meeshoPrice)}`);
      if (s.returnDiscount) details.push(`Disc: ₹${esc(s.returnDiscount)}`);
      if (s.mrp) details.push(`MRP: ₹${esc(s.mrp)}`);
      if (s.skuId) details.push(`SKU: ${esc(s.skuId)}`);
      if (s.chestSize && s.bustSize && s.chestSize !== s.bustSize) {
        details.push(`Chest: ${esc(s.chestSize)}"`);
        details.push(`Bust: ${esc(s.bustSize)}"`);
      } else if (s.chestSize || s.bustSize) {
        const val = s.chestSize || s.bustSize;
        details.push(`Chest/Bust: ${esc(val)}"`);
      }
      if (s.lengthSize) details.push(`Len: ${esc(s.lengthSize)}"`);
      if (s.hipSize) details.push(`Hip: ${esc(s.hipSize)}"`);
      if (s.shoulderSize) details.push(`Shldr: ${esc(s.shoulderSize)}"`);
      if (s.waistSize) details.push(`Waist: ${esc(s.waistSize)}"`);
      const wt = s.weightKg || s.kidsWeightKg;
      if (wt) details.push(`Wt: ${esc(wt)} kg`);
      html += `<div style="background:#22263a;padding:4px 8px;border-radius:4px;"><strong style="color:#7c5cfc;">${esc(s.size || s.sizeLabel)}</strong>: ${details.length ? details.join(', ') : 'No measurements'}</div>`;
    }
    html += '</div>';
    sizesEl.innerHTML = html;
    sizesEl.classList.remove('hidden');
  } else {
    sizesEl.classList.add('hidden');
  }

  card.classList.remove('hidden');
}

// ─── Save current catalog ──────────────────────────────────────────────────────

document.getElementById('btnSaveCatalog').addEventListener('click', async () => {
  if (!activeTabId) { showToast('No active tab', 'err'); return; }

  const catalogParam = (selectedCatalogIndex === 'all' && detectedCatalogs.length > 1) ? 'all' : selectedCatalogIndex;
  chrome.tabs.sendMessage(activeTabId, { type: 'CAPTURE_FORM', payload: { catalogIndex: catalogParam } }, async (resp) => {
    if (chrome.runtime.lastError || !resp) {
      showToast('Could not capture form. Is the page loaded?', 'err');
      return;
    }
    openSaveModal(resp);
  });
});

function renderModalCapturePreview(data) {
  const previewEl = document.getElementById('capturePreview');
  let html = '<strong>Captured fields:</strong><br/>';
  let capturedFieldCount = 0;
  for (const [key, label] of Object.entries(FIELD_LABELS)) {
    const val = data.fields?.[key];
    if (val !== undefined && val !== null && val !== '') {
      html += `<span style="color:#7c5cfc">${esc(label)}</span>: ${esc(val)}<br/>`;
      capturedFieldCount++;
    }
  }
  if (data.sizes && data.sizes.length > 0) {
    const validSizes = data.sizes.filter(s => s.size || s.sizeLabel);
    if (validSizes.length > 0) {
      html += `<br/><strong>Captured Sizes (${validSizes.length}):</strong><br/>`;
      const sizeItems = validSizes.map(s => {
        const details = [];
        if (s.inventory) details.push(`Inv: ${esc(s.inventory)}`);
        if (s.meeshoPrice) details.push(`Price: ₹${esc(s.meeshoPrice)}`);
        if (s.returnDiscount) details.push(`Disc: ₹${esc(s.returnDiscount)}`);
        if (s.mrp) details.push(`MRP: ₹${esc(s.mrp)}`);
        if (s.skuId) details.push(`SKU: ${esc(s.skuId)}`);
        const chest = s.chestSize || s.bustSize;
        if (chest) details.push(`Chest/Bust: ${esc(chest)}"`);
        if (s.lengthSize) details.push(`Len: ${esc(s.lengthSize)}"`);
        if (s.hipSize) details.push(`Hip: ${esc(s.hipSize)}"`);
        if (s.shoulderSize) details.push(`Shldr: ${esc(s.shoulderSize)}"`);
        if (s.waistSize) details.push(`Waist: ${esc(s.waistSize)}"`);
        const wt = s.weightKg || s.kidsWeightKg;
        if (wt) details.push(`Wt: ${esc(wt)} kg`);
        return `• <strong>${esc(s.size || s.sizeLabel)}</strong>${details.length ? ' (' + details.join(', ') + ')' : ''}`;
      }).join('<br/>');
      html += `<div style="font-size:12px;margin-top:4px;color:#374151">${sizeItems}</div>`;
      capturedFieldCount += validSizes.length;
    }
  }
  if (capturedFieldCount === 0) {
    html += '<em style="color:#f59e0b">No supported fields or sizes detected with values.</em>';
  }
  previewEl.innerHTML = html;
}

function openSaveModal(captureData) {
  const modal = document.getElementById('saveModal');
  const catalogRow = document.getElementById('modalCatalogSelectorRow');
  const catalogSelect = document.getElementById('modalCatalogSelect');
  const saveAllRow = document.getElementById('modalSaveAllRow');
  const chkSaveAll = document.getElementById('chkSaveAllCatalogs');

  if (chkSaveAll) chkSaveAll.checked = false;

  let activeData = captureData;

  if (captureData.catalogs && captureData.catalogs.length > 1) {
    catalogRow?.classList.remove('hidden');
    saveAllRow?.classList.remove('hidden');
    modal._allCatalogs = captureData.catalogs;

    if (catalogSelect) {
      catalogSelect.innerHTML = captureData.catalogs.map((c, idx) =>
        `<option value="${idx}">${esc(c.catalogLabel || `Catalog ${idx + 1}`)}</option>`
      ).join('');

      catalogSelect.onchange = () => {
        const idx = parseInt(catalogSelect.value, 10);
        const chosen = captureData.catalogs[idx] || captureData.catalogs[0];
        modal._captureData = chosen;
        renderModalCapturePreview(chosen);
      };
    }
    activeData = captureData.catalogs[0];
  } else {
    catalogRow?.classList.add('hidden');
    saveAllRow?.classList.add('hidden');
    modal._allCatalogs = null;
  }

  modal._captureData = activeData;
  renderModalCapturePreview(activeData);

  modal.classList.remove('hidden');
  document.getElementById('modalTemplateName').value = '';
  document.getElementById('modalNameError').classList.add('hidden');
  document.getElementById('modalTemplateName').focus();
}

document.getElementById('btnModalCancel').addEventListener('click', () => {
  document.getElementById('saveModal').classList.add('hidden');
});

document.getElementById('btnModalSave').addEventListener('click', async () => {
  const modal = document.getElementById('saveModal');
  const nameInput = document.getElementById('modalTemplateName');
  const nameError = document.getElementById('modalNameError');
  const name = nameInput.value.trim();
  const chkSaveAll = document.getElementById('chkSaveAllCatalogs');

  if (!name) {
    nameError.textContent = 'Template name is required.';
    nameError.classList.remove('hidden');
    nameInput.focus();
    return;
  }
  if (name.length > 80) {
    nameError.textContent = 'Name too long (max 80 characters).';
    nameError.classList.remove('hidden');
    return;
  }

  nameError.classList.add('hidden');
  const now = new Date().toISOString();

  if (chkSaveAll && chkSaveAll.checked && modal._allCatalogs && modal._allCatalogs.length > 1) {
    // Batch save all detected catalogs
    let lastId = null;
    for (const catData of modal._allCatalogs) {
      const catTitle = `${name} - ${catData.catalogLabel || 'Catalog ' + (catData.catalogIndex + 1)}`;
      const template = {
        id: generateId(),
        name: catTitle,
        categoryLabel: '',
        fields: catData.fields || {},
        sizes: catData.sizes || [],
        createdAt: now,
        updatedAt: now,
      };
      await saveTemplateToStorage(template);
      lastId = template.id;
    }
    modal.classList.add('hidden');
    await loadTemplatesIntoUI(lastId);
    renderTemplateList();
    showToast(`Saved ${modal._allCatalogs.length} templates!`, 'ok');
    setStatus('Saved All', 'ok');
    return;
  }

  const captureData = modal._captureData;
  const template = {
    id: generateId(),
    name,
    categoryLabel: '',
    fields: captureData.fields || {},
    sizes: captureData.sizes || [],
    createdAt: now,
    updatedAt: now,
  };

  await saveTemplateToStorage(template);
  modal.classList.add('hidden');
  await loadTemplatesIntoUI(template.id);
  renderTemplateList();
  showToast('Template saved: ' + name, 'ok');
  setStatus('Saved', 'ok');
});

// ─── Autofill ─────────────────────────────────────────────────────────────────

document.getElementById('btnAutofill').addEventListener('click', async () => {
  if (!selectedTemplate) { showToast('Select a template first', 'warn'); return; }
  if (!activeTabId) { showToast('No active tab', 'err'); return; }

  const overwrite = document.getElementById('chkOverwrite').checked;

  const templateSizes = (Array.isArray(selectedTemplate.sizes) && selectedTemplate.sizes.length > 0)
    ? selectedTemplate.sizes
    : (selectedTemplate.fields?.size || selectedTemplate.fields?.sizes)
      ? [{ size: selectedTemplate.fields.size || selectedTemplate.fields.sizes }]
      : [];
  if (templateSizes.length === 0) {
    showToast('⚠️ No sizes in template. Edit template to add sizes (e.g. Free Size, M, 4XL).', 'warn');
  }

  // Confirm if overwriting
  if (overwrite) {
    const confirmed = await showConfirm(
      'Overwrite Fields?',
      'This will replace existing values in the form with template values. Continue?'
    );
    if (!confirmed) return;
  }

  setStatus('Filling…', 'active');
  document.getElementById('btnAutofill').disabled = true;
  document.getElementById('fillReport').classList.add('hidden');
  document.getElementById('warningsBox').classList.add('hidden');

  chrome.tabs.sendMessage(
    activeTabId,
    {
      type: 'AUTOFILL',
      payload: {
        template: selectedTemplate,
        overwriteExisting: overwrite,
        catalogSelection: selectedCatalogIndex
      }
    },
    (resp) => {
      document.getElementById('btnAutofill').disabled = false;

      if (chrome.runtime.lastError || !resp || !resp.success) {
        setStatus('Error', 'error');
        showToast('Autofill failed. Check console.', 'err');
        return;
      }

      renderFillReport(resp.reports);
      setStatus('Done', 'ok');
      const count = resp.reports?.length || 1;
      showToast(count > 1 ? `Autofill complete for ${count} catalogs!` : 'Autofill complete!', 'ok');
    }
  );
});

function renderFillReport(reports) {
  const box = document.getElementById('fillReport');
  const content = document.getElementById('reportContent');
  const warnBox = document.getElementById('warningsBox');
  const warnList = document.getElementById('warningsList');

  const warnings = [];
  let html = '';

  for (const { tabLabel, report } of reports) {
    html += `<div class="report-group" style="margin-bottom:8px"><strong style="font-size:12px;color:#7c5cfc">${esc(tabLabel)}</strong></div>`;

    if (report.filled && report.filled.length > 0) {
      html += `<div class="report-group"><div class="report-label">✅ Filled</div><div class="report-chips">` +
        report.filled.map(k => `<span class="chip chip-green">${esc(FIELD_LABELS[k] || k)}</span>`).join('') +
        `</div></div>`;
    }
    if (report.skipped && report.skipped.length > 0) {
      html += `<div class="report-group"><div class="report-label">⏭ Skipped (non-empty)</div><div class="report-chips">` +
        report.skipped.map(k => {
          const reason = report.fieldResults?.[k]?.reason ? ` (${report.fieldResults[k].reason})` : '';
          return `<span class="chip chip-gray" title="${esc(reason)}">${esc(FIELD_LABELS[k] || k)}</span>`;
        }).join('') +
        `</div></div>`;
    }

    // Fields that need configuration (e.g. Fabric found on page but not specified in profile)
    const needsConfigKeys = Object.entries(report.fieldResults || {})
      .filter(([, v]) => v.status === 'needs_configuration')
      .map(([k]) => k);

    if (needsConfigKeys.length > 0) {
      html += `<div class="report-group"><div class="report-label">⚙️ Needs Configuration</div><div class="report-chips">` +
        needsConfigKeys.map(k => `<span class="chip chip-yellow" title="Needs value in template">${esc(FIELD_LABELS[k] || k)}: not configured</span>`).join('') +
        `</div></div>`;
      warnings.push(...needsConfigKeys.map(k => (FIELD_LABELS[k] || k) + ' detected on page but needs configuration in profile'));
    }

    // Only genuine not_found (template had value, but control not found on page)
    const notFoundKeys = Object.entries(report.fieldResults || {})
      .filter(([, v]) => v.status === 'not_found')
      .map(([k]) => k);

    if (notFoundKeys.length > 0) {
      html += `<div class="report-group"><div class="report-label">❓ Not found on page</div><div class="report-chips">` +
        notFoundKeys.map(k => `<span class="chip chip-yellow">${esc(FIELD_LABELS[k] || k)}</span>`).join('') +
        `</div></div>`;
      warnings.push(...notFoundKeys.map(k => 'Field not on page: ' + (FIELD_LABELS[k] || k)));
    }

    if (report.ambiguous && report.ambiguous.length > 0) {
      html += `<div class="report-group"><div class="report-label">⚠️ Ambiguous</div><div class="report-chips">` +
        report.ambiguous.map(k => {
          const reason = report.fieldResults?.[k]?.reason ? ` (${report.fieldResults[k].reason})` : '';
          return `<span class="chip chip-yellow" title="${esc(reason)}">${esc(FIELD_LABELS[k] || k)}</span>`;
        }).join('') +
        `</div>`;

      // If candidate sections exist, render buttons for user to choose
      for (const k of report.ambiguous) {
        const candidates = report.ambiguousFieldCandidates?.[k];
        if (candidates && candidates.length > 0) {
          html += `<div class="ambiguous-resolve-panel" style="margin-top:6px;font-size:11px;background:#fff8e1;border:1px solid #ffe082;border-radius:4px;padding:6px;">` +
            `<div style="font-weight:600;color:#b78103;margin-bottom:4px;">Multiple locations found for ${esc(FIELD_LABELS[k] || k)}. Choose section:</div>` +
            candidates.map(c => `
              <button type="button" class="btn btn-secondary btn-xs btn-resolve-ambiguous" data-field="${esc(k)}" data-index="${c.index}" style="margin:2px 4px 2px 0;padding:3px 8px;font-size:11px;cursor:pointer;">
                Fill: ${esc(c.sectionHeading || c.label || ('Option ' + (c.index + 1)))}
              </button>
            `).join('') +
            `</div>`;
        }
      }
      html += `</div>`;
      warnings.push(...report.ambiguous.map(k => 'Ambiguous field (multiple controls found): ' + (FIELD_LABELS[k] || k)));
    }

    if (report.failed && report.failed.length > 0) {
      html += `<div class="report-group"><div class="report-label">❌ Failed</div><div class="report-chips">` +
        report.failed.map(k => {
          const detail = report.fieldResults?.[k];
          let reasonText = detail?.reason || '';
          if (detail?.available && detail.available.length) {
            reasonText += ` (Available: ${detail.available.join(', ')})`;
          }
          return `<span class="chip chip-red" title="${esc(reasonText)}">${esc(FIELD_LABELS[k] || k)}${reasonText ? ': ' + esc(reasonText) : ''}</span>`;
        }).join('') +
        `</div></div>`;
      warnings.push(...report.failed.map(k => {
        const detail = report.fieldResults?.[k];
        return `Failed ${FIELD_LABELS[k] || k}: ${detail?.reason || 'unspecified'}`;
      }));
    }

    if (report.sizeReport) {
      const sr = report.sizeReport;
      const hasControlSizes = (sr.sizeControlFilled && sr.selectedSizes && sr.selectedSizes.length > 0) || (sr.selectedSizes && sr.selectedSizes.length > 0);
      const sizeListStr = hasControlSizes ? sr.selectedSizes.join(', ') : '';

      let headerText = '📐 Size & Inventory';
      if (hasControlSizes && sr.domRowsFound > 0) {
        headerText = `📐 Size: ${sizeListStr} (${sr.domRowsFound} rows detected)`;
      } else if (hasControlSizes) {
        headerText = `📐 Size: ${sizeListStr}`;
      } else if (sr.domRowsFound > 0) {
        headerText = `📐 Size & Inventory (${sr.domRowsFound} detected)`;
      } else {
        headerText = `📐 Size & Inventory (0 detected)`;
      }

      html += `<div class="report-group"><div class="report-label">${esc(headerText)}</div>`;
      if (hasControlSizes) {
        html += `<span class="chip chip-green">Selected: ${esc(sizeListStr)}</span> `;
      }
      if (sr.domRowsFound > 0) {
        html += `<span class="chip chip-green">${sr.filled} values filled</span> ` +
          (sr.skipped > 0 ? `<span class="chip chip-gray">${sr.skipped} skipped</span> ` : '');
      } else if (!hasControlSizes) {
        html += `<span class="chip chip-gray">0 values filled</span> `;
        if (sr.sizeControlFound && !sr.sizeControlFilled) {
          html += `<div style="font-size:11px;color:#856404;margin-top:4px;padding:3px 6px;background:#fff3cd;border-radius:3px;">⚠️ Size dropdown found on page, but matching sizes were not selected. Edit your template to configure sizes (e.g. Free Size, M, 4XL, Top M, Bottom L).</div>`;
        }
      }
      if (sr.unmatched && sr.unmatched.length > 0) {
        html += `<span class="chip chip-yellow">${sr.unmatched.length} unmatched</span>`;
        for (const u of sr.unmatched) {
          const reason = typeof u === 'object' ? u.reason : `Unmatched size row: "${u}"`;
          html += `<div style="font-size:11px;color:#856404;margin-top:4px;padding:3px 6px;background:#fff3cd;border-radius:3px;">⚠️ ${esc(reason)}</div>`;
          warnings.push(reason);
        }
      }
      html += '</div>';
    }
  }

  content.innerHTML = html;

  // Attach handlers for ambiguous section resolution buttons
  content.querySelectorAll('.btn-resolve-ambiguous').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      const fieldKey = btn.dataset.field;
      const candidateIndex = parseInt(btn.dataset.index, 10);
      const templateValue = selectedTemplate?.fields?.[fieldKey];
      const overwrite = document.getElementById('chkOverwrite').checked;

      btn.disabled = true;
      btn.textContent = 'Filling…';

      chrome.tabs.sendMessage(
        activeTabId,
        {
          type: 'RESOLVE_AMBIGUOUS_FIELD',
          payload: {
            fieldKey,
            candidateIndex,
            templateValue,
            overwriteExisting: overwrite
          }
        },
        (resp) => {
          if (resp && resp.success && resp.result?.status === 'filled') {
            btn.textContent = '✅ Filled';
            btn.style.background = '#e6f4ea';
            btn.style.borderColor = '#34a853';
            btn.style.color = '#137333';
            showToast(`${FIELD_LABELS[fieldKey] || fieldKey} filled successfully!`, 'ok');
          } else {
            btn.textContent = '❌ Failed';
            btn.style.background = '#fce8e6';
            btn.style.borderColor = '#ea4335';
            showToast(`Could not fill: ${resp?.result?.reason || 'error'}`, 'err');
          }
        }
      );
    });
  });

  box.classList.remove('hidden');

  if (warnings.length > 0) {
    warnList.innerHTML = warnings.map(w => `<li>${esc(w)}</li>`).join('');
    warnBox.classList.remove('hidden');
  } else {
    warnBox.classList.add('hidden');
  }
}

// ─── Templates tab ────────────────────────────────────────────────────────────

async function renderTemplateList(filter = '') {
  const listEl = document.getElementById('templateList');
  const list = filter
    ? allTemplates.filter((t) => t.name.toLowerCase().includes(filter.toLowerCase()))
    : allTemplates;

  if (list.length === 0) {
    listEl.innerHTML = '<p class="empty-hint">No templates found.</p>';
    return;
  }

  listEl.innerHTML = list.map((t) => `
    <div class="template-card" data-id="${esc(t.id)}">
      <div class="template-card-info">
        <div class="template-card-name">${esc(t.name)}</div>
        <div class="template-card-meta">${t.sizes?.length || 0} sizes · ${formatDate(t.updatedAt)}</div>
      </div>
      <div class="template-card-actions">
        <button class="icon-btn" title="Edit" data-action="edit" data-id="${esc(t.id)}">✏️</button>
        <button class="icon-btn" title="Duplicate" data-action="dup" data-id="${esc(t.id)}">📋</button>
        <button class="icon-btn danger" title="Delete" data-action="del" data-id="${esc(t.id)}">🗑️</button>
      </div>
    </div>`).join('');

  // Attach action handlers
  listEl.querySelectorAll('[data-action]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const action = btn.dataset.action;
      const id = btn.dataset.id;
      const template = allTemplates.find((t) => t.id === id);
      if (!template) return;
      if (action === 'edit') openEditPanel(template);
      else if (action === 'dup') duplicateTemplate(id);
      else if (action === 'del') deleteTemplate(id);
    });
  });
}

document.getElementById('templateSearch').addEventListener('input', (e) => {
  renderTemplateList(e.target.value);
});

// ─── Edit panel ───────────────────────────────────────────────────────────────

let editingTemplate = null;

function openEditPanel(template) {
  editingTemplate = JSON.parse(JSON.stringify(template)); // deep clone
  document.getElementById('editPanel').classList.remove('hidden');
  document.getElementById('editPanelTitle').textContent = 'Edit: ' + template.name;
  document.getElementById('editName').value = template.name;
  document.getElementById('editCategory').value = template.categoryLabel || '';

  // Render fields grid
  const grid = document.getElementById('editFieldsGrid');
  grid.innerHTML = '';
  for (const [key, label] of Object.entries(FIELD_LABELS)) {
    const val = template.fields?.[key] || '';
    grid.innerHTML += `
      <div class="field-group">
        <label class="field-label" for="ef_${key}">${esc(label)}</label>
        <input type="text" id="ef_${key}" class="text-input" value="${esc(val)}" data-field="${key}" />
      </div>`;
  }

  // Render size rows
  renderSizeRowsEditor(editingTemplate.sizes || []);

  document.getElementById('editPanel').scrollIntoView({ behavior: 'smooth' });
}

function readCurrentSizeRowsFromDOM() {
  if (!editingTemplate) return [];
  const sizeEntries = document.querySelectorAll('#sizeRowsContainer .size-row-entry');
  const sizes = [];
  sizeEntries.forEach((row) => {
    const getVal = (field) => row.querySelector(`[data-size-field="${field}"]`)?.value?.trim() || '';
    const sz = getVal('sizeLabel');
    const wt = getVal('weightKg');
    const chest = getVal('chestSize');
    const bust = getVal('bustSize');
    sizes.push({
      size: sz,
      sizeLabel: sz,
      inventory: getVal('inventory'),
      meeshoPrice: getVal('meeshoPrice'),
      returnDiscount: getVal('returnDiscount'),
      mrp: getVal('mrp'),
      skuId: getVal('skuId'),
      chestSize: chest || bust,
      bustSize: bust || chest,
      lengthSize: getVal('lengthSize'),
      hipSize: getVal('hipSize'),
      shoulderSize: getVal('shoulderSize'),
      waistSize: getVal('waistSize'),
      weightKg: wt,
      kidsWeightKg: wt,
    });
  });
  editingTemplate.sizes = sizes;
  return sizes;
}

function renderSizeRowsEditor(sizes) {
  const container = document.getElementById('sizeRowsContainer');
  container.innerHTML = sizes.map((s, i) => `
    <div class="size-row-entry" data-size-idx="${i}">
      <div class="size-row-header">
        <input type="text" class="text-input" placeholder="Size (e.g. M, 2-3 Years)" value="${esc(s.size || s.sizeLabel || '')}" data-size-field="sizeLabel" list="meeshoSizeSuggestions" style="font-weight:600;flex:1;" />
        <button class="icon-btn danger" data-action="removeSize" data-idx="${i}" title="Remove">✕</button>
      </div>
      <div class="size-measurements-grid">
        <input type="text" class="text-input" placeholder="Inv" title="Inventory" value="${esc(s.inventory || '')}" data-size-field="inventory" />
        <input type="text" class="text-input" placeholder="Price" title="Meesho Price" value="${esc(s.meeshoPrice || '')}" data-size-field="meeshoPrice" />
        <input type="text" class="text-input" placeholder="Disc" title="Wrong/Defective Return Discount (₹)" value="${esc(s.returnDiscount || '')}" data-size-field="returnDiscount" />
        <input type="text" class="text-input" placeholder="MRP" title="MRP" value="${esc(s.mrp || '')}" data-size-field="mrp" />
        <input type="text" class="text-input" placeholder="SKU" title="SKU ID (optional)" value="${esc(s.skuId || '')}" data-size-field="skuId" />
        <input type="text" class="text-input" placeholder="Chest*" title="Chest Size* (INCH)" value="${esc(s.chestSize || s.bustSize || '')}" data-size-field="chestSize" />
        <input type="text" class="text-input" placeholder="Bust" title="Bust Size (INCH)" value="${esc(s.bustSize || s.chestSize || '')}" data-size-field="bustSize" />
        <input type="text" class="text-input" placeholder="Length" title="Length Size (INCH)" value="${esc(s.lengthSize || '')}" data-size-field="lengthSize" />
        <input type="text" class="text-input" placeholder="Hip" title="Hip Size (INCH)" value="${esc(s.hipSize || '')}" data-size-field="hipSize" />
        <input type="text" class="text-input" placeholder="Shoulder" title="Shoulder Size (INCH)" value="${esc(s.shoulderSize || '')}" data-size-field="shoulderSize" />
        <input type="text" class="text-input" placeholder="Waist" title="Waist Size (INCH)" value="${esc(s.waistSize || '')}" data-size-field="waistSize" />
        <input type="text" class="text-input" placeholder="Wt(kg)" title="Weight (kg)" value="${esc(s.weightKg || s.kidsWeightKg || '')}" data-size-field="weightKg" />
      </div>
    </div>`).join('');

  container.querySelectorAll('[data-action="removeSize"]').forEach((btn) => {
    btn.addEventListener('click', () => {
      readCurrentSizeRowsFromDOM();
      const idx = parseInt(btn.dataset.idx);
      editingTemplate.sizes.splice(idx, 1);
      renderSizeRowsEditor(editingTemplate.sizes);
    });
  });
}

document.querySelectorAll('.btn-quick-size').forEach((btn) => {
  btn.addEventListener('click', () => {
    if (!editingTemplate) return;
    readCurrentSizeRowsFromDOM();
    if (!Array.isArray(editingTemplate.sizes)) editingTemplate.sizes = [];
    const sz = btn.dataset.size;
    const emptyRow = editingTemplate.sizes.find(s => !(s.size || s.sizeLabel));
    if (emptyRow) {
      emptyRow.size = sz;
      emptyRow.sizeLabel = sz;
    } else {
      editingTemplate.sizes.push({
        size: sz,
        sizeLabel: sz,
        inventory: '',
        meeshoPrice: '',
        returnDiscount: '',
        mrp: '',
        skuId: '',
        chestSize: '',
        bustSize: '',
        lengthSize: '',
        hipSize: '',
        shoulderSize: '',
        waistSize: '',
        weightKg: '',
        kidsWeightKg: '',
      });
    }
    renderSizeRowsEditor(editingTemplate.sizes);
  });
});

document.getElementById('btnAddSize').addEventListener('click', () => {
  if (!editingTemplate) return;
  readCurrentSizeRowsFromDOM();
  editingTemplate.sizes.push({
    size: '',
    sizeLabel: '',
    inventory: '',
    meeshoPrice: '',
    returnDiscount: '',
    mrp: '',
    skuId: '',
    chestSize: '',
    bustSize: '',
    lengthSize: '',
    hipSize: '',
    shoulderSize: '',
    waistSize: '',
    weightKg: '',
    kidsWeightKg: '',
  });
  renderSizeRowsEditor(editingTemplate.sizes);
});

const ALL_KIDS_YEAR_SIZES = [
  '0-1 Years', '1-2 Years', '2-3 Years', '3-4 Years', '4-5 Years', '5-6 Years',
  '6-7 Years', '7-8 Years', '8-9 Years', '9-10 Years', '10-11 Years', '11-12 Years',
  '12-13 Years', '13-14 Years', '14-15 Years', '15-16 Years'
];

document.getElementById('btnAddAllKidsYears')?.addEventListener('click', () => {
  if (!editingTemplate) return;
  readCurrentSizeRowsFromDOM();
  if (!Array.isArray(editingTemplate.sizes)) editingTemplate.sizes = [];
  const existingSet = new Set(editingTemplate.sizes.map(s => (s.size || s.sizeLabel || '').trim().toLowerCase()));
  for (const sz of ALL_KIDS_YEAR_SIZES) {
    if (!existingSet.has(sz.toLowerCase())) {
      editingTemplate.sizes.push({
        size: sz,
        sizeLabel: sz,
        inventory: '',
        meeshoPrice: '',
        returnDiscount: '',
        mrp: '',
        skuId: '',
        chestSize: '',
        bustSize: '',
        lengthSize: '',
        hipSize: '',
        shoulderSize: '',
        waistSize: '',
        weightKg: '',
        kidsWeightKg: '',
      });
    }
  }
  renderSizeRowsEditor(editingTemplate.sizes);
});

document.getElementById('btnCloseEdit').addEventListener('click', () => {
  document.getElementById('editPanel').classList.add('hidden');
  editingTemplate = null;
});
document.getElementById('btnCancelEdit').addEventListener('click', () => {
  document.getElementById('editPanel').classList.add('hidden');
  editingTemplate = null;
});

document.getElementById('btnSaveEdit').addEventListener('click', async () => {
  if (!editingTemplate) return;

  // Read back field values
  const nameVal = document.getElementById('editName').value.trim();
  if (!nameVal) { showToast('Template name required', 'warn'); return; }

  editingTemplate.name = nameVal;
  editingTemplate.categoryLabel = document.getElementById('editCategory').value.trim();

  document.querySelectorAll('#editFieldsGrid [data-field]').forEach((inp) => {
    editingTemplate.fields[inp.dataset.field] = inp.value.trim();
  });

  // Read size rows from DOM and retain only non-empty entries
  readCurrentSizeRowsFromDOM();
  editingTemplate.sizes = (editingTemplate.sizes || []).filter(s => (s.size || s.sizeLabel));

  const savedId = editingTemplate.id;
  await saveTemplateToStorage(editingTemplate);
  allTemplates = await getAllTemplates();
  renderTemplateList();
  await loadTemplatesIntoUI(savedId);
  document.getElementById('editPanel').classList.add('hidden');
  editingTemplate = null;
  showToast('Template updated', 'ok');
});

// ─── Duplicate / Delete ───────────────────────────────────────────────────────

async function duplicateTemplate(id) {
  const source = allTemplates.find((t) => t.id === id);
  if (!source) return;
  const now = new Date().toISOString();
  const copy = { ...JSON.parse(JSON.stringify(source)), id: generateId(), name: source.name + ' (Copy)', createdAt: now, updatedAt: now };
  await saveTemplateToStorage(copy);
  allTemplates = await getAllTemplates();
  renderTemplateList();
  await loadTemplatesIntoUI(copy.id);
  showToast('Template duplicated', 'ok');
}

async function deleteTemplate(id) {
  const t = allTemplates.find((t) => t.id === id);
  if (!t) return;
  const confirmed = await showConfirm('Delete Template', `Delete "${t.name}"? This cannot be undone.`);
  if (!confirmed) return;
  await deleteTemplateFromStorage(id);
  allTemplates = await getAllTemplates();
  renderTemplateList();
  loadTemplatesIntoUI();
  showToast('Template deleted', 'ok');
}

// ─── Confirm modal ────────────────────────────────────────────────────────────

function showConfirm(title, body) {
  return new Promise((resolve) => {
    document.getElementById('confirmTitle').textContent = title;
    document.getElementById('confirmBody').textContent = body;
    const modal = document.getElementById('confirmModal');
    modal.classList.remove('hidden');

    function cleanup() { modal.classList.add('hidden'); }

    document.getElementById('btnConfirmYes').onclick = () => { cleanup(); resolve(true); };
    document.getElementById('btnConfirmNo').onclick = () => { cleanup(); resolve(false); };
  });
}

// ─── Export / Import ──────────────────────────────────────────────────────────

document.getElementById('btnExport').addEventListener('click', async () => {
  const templates = await getAllTemplates();
  const root = { schemaVersion: SCHEMA_VERSION, templates };
  const json = JSON.stringify(root, null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'meesho-templates-' + new Date().toISOString().slice(0, 10) + '.json';
  a.click();
  URL.revokeObjectURL(url);
  showToast('Exported ' + templates.length + ' template(s)', 'ok');
});

let importParsed = null;

document.getElementById('importFileInput').addEventListener('change', (e) => {
  const file = e.target.files[0];
  if (!file) return;

  const MAX_SIZE = 500 * 1024;
  if (file.size > MAX_SIZE) {
    showToast('File too large (max 500 KB)', 'err');
    return;
  }

  const reader = new FileReader();
  reader.onload = (ev) => {
    try {
      importParsed = JSON.parse(ev.target.result);
      if (!importParsed || !Array.isArray(importParsed.templates)) {
        throw new Error('Missing templates array');
      }
      const preview = document.getElementById('importPreview');
      preview.textContent = `Ready to import ${importParsed.templates.length} template(s): ` +
        importParsed.templates.map(t => t.name).join(', ');
      preview.classList.remove('hidden');
      document.getElementById('btnImport').disabled = false;
    } catch (err) {
      showToast('Invalid JSON: ' + err.message, 'err');
      importParsed = null;
      document.getElementById('btnImport').disabled = true;
    }
  };
  reader.readAsText(file);
});

document.getElementById('btnImport').addEventListener('click', async () => {
  if (!importParsed || !Array.isArray(importParsed.templates)) {
    showToast('No valid file loaded', 'warn');
    return;
  }

  const overwrite = document.getElementById('chkOverwriteImport').checked;

  if (overwrite) {
    const confirmed = await showConfirm(
      'Replace All Templates?',
      'This will delete all existing templates and replace them with the imported ones.'
    );
    if (!confirmed) return;
  }

  const migratedImports = importParsed.templates.map(migrateTemplate);

  if (overwrite) {
    await new Promise((resolve) => {
      chrome.storage.local.set(
        { [STORAGE_KEYS.TEMPLATES]: { schemaVersion: SCHEMA_VERSION, templates: migratedImports } },
        resolve
      );
    });
    showToast(`Imported ${migratedImports.length} template(s)`, 'ok');
  } else {
    const existing = await getAllTemplates();
    const existingIds = new Set(existing.map((t) => t.id));
    let added = 0;
    for (const t of migratedImports) {
      if (!existingIds.has(t.id)) { existing.push(t); added++; }
    }
    await new Promise((resolve) => {
      chrome.storage.local.set(
        { [STORAGE_KEYS.TEMPLATES]: { schemaVersion: SCHEMA_VERSION, templates: existing } },
        resolve
      );
    });
    showToast(`Added ${added} new template(s)`, 'ok');
  }

  allTemplates = await getAllTemplates();
  renderTemplateList();
  loadTemplatesIntoUI();
  importParsed = null;
  document.getElementById('btnImport').disabled = true;
  document.getElementById('importPreview').classList.add('hidden');
});

// ─── Clear draft ──────────────────────────────────────────────────────────────

document.getElementById('btnClearDraft').addEventListener('click', async () => {
  const confirmed = await showConfirm('Clear Draft', 'Clear all locally recorded draft values?');
  if (!confirmed) return;
  await clearDraftFromStorage();
  showToast('Draft cleared', 'ok');
});

// ─── Draft status listener ────────────────────────────────────────────────────

chrome.runtime.onMessage.addListener((msg) => {
  if (msg.type === 'DRAFT_STATUS') {
    const el = document.getElementById('draftStatus');
    const txt = document.getElementById('draftStatusText');
    el.classList.remove('hidden');
    txt.textContent = msg.payload || 'Draft saved locally.';
  }
});

// ─── Init ─────────────────────────────────────────────────────────────────────

async function init() {
  await loadTemplatesIntoUI();
  renderTemplateList();
  await detectActivePage();

  // Check draft
  const draft = await getDraftFromStorage();
  if (draft) {
    document.getElementById('draftStatus').classList.remove('hidden');
    document.getElementById('draftStatusText').textContent =
      '📝 Draft available from ' + formatDate(draft.updatedAt);
  }
}

init();
