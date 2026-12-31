// shared/storage.js
// Abstraction over chrome.storage.local with migration support.

import { STORAGE_KEYS, SCHEMA_VERSION } from './constants.js';
import { buildStorageRoot, migrateStorage, generateId, validateTemplate } from './schema.js';

// ─── Internal helpers ─────────────────────────────────────────────────────────

async function getRaw() {
  return new Promise((resolve) => {
    chrome.storage.local.get(null, (items) => resolve(items));
  });
}

async function setRaw(items) {
  return new Promise((resolve, reject) => {
    chrome.storage.local.set(items, () => {
      if (chrome.runtime.lastError) reject(chrome.runtime.lastError);
      else resolve();
    });
  });
}

async function removeKey(key) {
  return new Promise((resolve) => {
    chrome.storage.local.remove(key, resolve);
  });
}

// ─── Root (template store) ────────────────────────────────────────────────────

async function loadRoot() {
  const raw = await getRaw();
  const storedVersion = raw[STORAGE_KEYS.SCHEMA_VERSION] ?? 0;
  let root;

  if (raw[STORAGE_KEYS.TEMPLATES]) {
    try {
      root = raw[STORAGE_KEYS.TEMPLATES];
      if (typeof root === 'string') root = JSON.parse(root);
    } catch {
      root = buildStorageRoot([]);
    }
  } else {
    root = buildStorageRoot([]);
  }

  // Run migration if needed
  if (storedVersion < SCHEMA_VERSION || !root.schemaVersion) {
    root = migrateStorage(root);
    await saveRoot(root);
  }

  return root;
}

async function saveRoot(root) {
  await setRaw({
    [STORAGE_KEYS.TEMPLATES]: root,
    [STORAGE_KEYS.SCHEMA_VERSION]: root.schemaVersion,
  });
}

// ─── Public template API ──────────────────────────────────────────────────────

export async function getAllTemplates() {
  const root = await loadRoot();
  return root.templates || [];
}

export async function getTemplate(id) {
  const templates = await getAllTemplates();
  return templates.find((t) => t.id === id) || null;
}

export async function saveTemplate(template) {
  const check = validateTemplate(template);
  if (!check.valid) throw new Error(check.reason);

  const root = await loadRoot();
  const idx = root.templates.findIndex((t) => t.id === template.id);
  const now = new Date().toISOString();

  if (idx >= 0) {
    root.templates[idx] = { ...template, updatedAt: now };
  } else {
    root.templates.push({ ...template, createdAt: now, updatedAt: now });
  }

  await saveRoot(root);
  return template.id;
}

export async function deleteTemplate(id) {
  const root = await loadRoot();
  root.templates = root.templates.filter((t) => t.id !== id);
  await saveRoot(root);
}

export async function renameTemplate(id, newName) {
  const root = await loadRoot();
  const t = root.templates.find((t) => t.id === id);
  if (!t) throw new Error('Template not found: ' + id);
  t.name = newName.trim();
  t.updatedAt = new Date().toISOString();
  await saveRoot(root);
}

export async function duplicateTemplate(id) {
  const source = await getTemplate(id);
  if (!source) throw new Error('Template not found: ' + id);
  const now = new Date().toISOString();
  const copy = {
    ...source,
    id: generateId(),
    name: source.name + ' (Copy)',
    createdAt: now,
    updatedAt: now,
  };
  const root = await loadRoot();
  root.templates.push(copy);
  await saveRoot(root);
  return copy.id;
}

// ─── Draft API ────────────────────────────────────────────────────────────────

export async function saveDraft(draftData) {
  await setRaw({
    [STORAGE_KEYS.DRAFT]: {
      updatedAt: new Date().toISOString(),
      ...draftData,
    },
  });
}

export async function getDraft() {
  return new Promise((resolve) => {
    chrome.storage.local.get(STORAGE_KEYS.DRAFT, (items) => {
      resolve(items[STORAGE_KEYS.DRAFT] || null);
    });
  });
}

export async function clearDraft() {
  await removeKey(STORAGE_KEYS.DRAFT);
}

// ─── Export / Import ──────────────────────────────────────────────────────────

export async function exportAllTemplates() {
  const root = await loadRoot();
  return JSON.stringify(root, null, 2);
}

export async function importTemplates(jsonString, overwrite = false) {
  let parsed;
  try {
    parsed = JSON.parse(jsonString);
  } catch {
    throw new Error('Invalid JSON: could not parse the file.');
  }

  const migrated = migrateStorage(parsed);

  if (!Array.isArray(migrated.templates)) {
    throw new Error('Import failed: no templates array found.');
  }

  // Validate each template
  for (const t of migrated.templates) {
    const check = validateTemplate(t);
    if (!check.valid) throw new Error('Import failed – ' + check.reason);
  }

  if (overwrite) {
    await saveRoot(migrated);
    return migrated.templates.length;
  } else {
    // Merge: skip duplicates by id
    const root = await loadRoot();
    const existingIds = new Set(root.templates.map((t) => t.id));
    let added = 0;
    for (const t of migrated.templates) {
      if (!existingIds.has(t.id)) {
        root.templates.push(t);
        added++;
      }
    }
    await saveRoot(root);
    return added;
  }
}

// ─── Settings ─────────────────────────────────────────────────────────────────

export async function getSettings() {
  return new Promise((resolve) => {
    chrome.storage.local.get(STORAGE_KEYS.SETTINGS, (items) => {
      resolve(items[STORAGE_KEYS.SETTINGS] || {});
    });
  });
}

export async function saveSettings(settings) {
  await setRaw({ [STORAGE_KEYS.SETTINGS]: settings });
}
