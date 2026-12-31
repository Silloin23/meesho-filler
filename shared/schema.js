// shared/schema.js — v2
// Template schema definitions with migration from v1 → v2 (adds fitShape).

import { SCHEMA_VERSION, FIELD_REGISTRY } from './constants.js';

export function generateId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 9);
}

export function createBlankTemplate(name = 'New Template') {
  const now = new Date().toISOString();
  const fields = {};
  for (const key of Object.keys(FIELD_REGISTRY)) fields[key] = '';
  return {
    id: generateId(),
    name,
    categoryLabel: '',
    fields,
    sizes: [],
    createdAt: now,
    updatedAt: now,
  };
}

export function createBlankSizeEntry(sizeLabel = '') {
  const clean = (sizeLabel || '').trim();
  return {
    size: clean,
    sizeLabel: clean,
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
  };
}

export function buildStorageRoot(templates = []) {
  return { schemaVersion: SCHEMA_VERSION, templates };
}

/**
 * Migrate any storage root to the current schema version.
 * NEVER deletes existing field values — only fills missing keys with ''.
 */
export function migrateStorage(root) {
  if (!root || typeof root !== 'object') return buildStorageRoot([]);
  let { schemaVersion = 0, templates = [] } = root;

  // v0 → v1 (initial schema)
  if (schemaVersion < 1) {
    templates = templates.map(t => ensureFieldKeys(t));
    schemaVersion = 1;
  }

  // v1 → v2 (adds fitShape + extended aliases)
  if (schemaVersion < 2) {
    templates = templates.map(t => ensureFieldKeys(t));
    schemaVersion = 2;
  }

  // v2 → v3 (adds fabric, patternAndPrint, patternType, sleeveStyling, type, neckCollar, surfaceStyling)
  if (schemaVersion < 3) {
    templates = templates.map(t => {
      const migrated = ensureFieldKeys(t);
      if (t.fields?.pattern) {
        if (!migrated.fields.patternType) migrated.fields.patternType = t.fields.pattern;
        if (!migrated.fields.patternAndPrint) migrated.fields.patternAndPrint = t.fields.pattern;
      }
      if (t.fields?.neck && !migrated.fields.neckCollar) {
        migrated.fields.neckCollar = t.fields.neck;
      }
      return migrated;
    });
    schemaVersion = 3;
  }

  return { schemaVersion, templates };
}

function ensureFieldKeys(t) {
  const fields = { ...(t.fields || {}) };
  for (const key of Object.keys(FIELD_REGISTRY)) {
    if (!(key in fields)) fields[key] = '';
  }
  if (fields.pattern && !fields.patternType) fields.patternType = fields.pattern;
  if (fields.pattern && !fields.patternAndPrint) fields.patternAndPrint = fields.pattern;
  if (fields.patternType && !fields.pattern) fields.pattern = fields.patternType;
  if (fields.neck && !fields.neckCollar) fields.neckCollar = fields.neck;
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
    name: (t.name || 'Migrated Template').replace(/[\u200B-\u200D\uFEFF]/g, '').trim(),
    categoryLabel: t.categoryLabel || '',
    fields,
    sizes,
    createdAt: t.createdAt || new Date().toISOString(),
    updatedAt: t.updatedAt || new Date().toISOString(),
  };
}

export function validateTemplate(template) {
  if (!template || typeof template !== 'object')
    return { valid: false, reason: 'Template must be an object.' };
  if (typeof template.id !== 'string' || !template.id)
    return { valid: false, reason: 'Template must have a non-empty id string.' };
  if (typeof template.name !== 'string' || !template.name.trim())
    return { valid: false, reason: 'Template must have a non-empty name.' };
  if (!template.fields || typeof template.fields !== 'object')
    return { valid: false, reason: 'Template must have a fields object.' };
  if (!Array.isArray(template.sizes))
    return { valid: false, reason: 'Template must have a sizes array.' };
  return { valid: true };
}
