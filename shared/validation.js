// shared/validation.js
// Input validation utilities for imports, template names, and payloads.

import { MAX_IMPORT_BYTES, MAX_TEMPLATE_NAME_LENGTH } from './constants.js';

/**
 * Validate a raw string as importable JSON.
 * Returns { valid: true, data: parsedObject } or { valid: false, reason: string }
 */
export function validateImportPayload(rawString) {
  if (typeof rawString !== 'string') {
    return { valid: false, reason: 'Payload must be a string.' };
  }

  const byteLength = new TextEncoder().encode(rawString).length;
  if (byteLength > MAX_IMPORT_BYTES) {
    return {
      valid: false,
      reason: `Import payload is too large (${(byteLength / 1024).toFixed(1)} KB). Maximum allowed is ${MAX_IMPORT_BYTES / 1024} KB.`,
    };
  }

  let parsed;
  try {
    parsed = JSON.parse(rawString);
  } catch (err) {
    return { valid: false, reason: 'JSON parse error: ' + err.message };
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return { valid: false, reason: 'Import must be a JSON object (not an array or primitive).' };
  }

  return { valid: true, data: parsed };
}

/**
 * Validate a proposed template name.
 * @param {string} name
 * @returns {{ valid: boolean, reason?: string }}
 */
export function validateTemplateName(name) {
  if (typeof name !== 'string') {
    return { valid: false, reason: 'Name must be a string.' };
  }
  const trimmed = name.trim();
  if (!trimmed) {
    return { valid: false, reason: 'Template name cannot be empty.' };
  }
  if (trimmed.length > MAX_TEMPLATE_NAME_LENGTH) {
    return {
      valid: false,
      reason: `Template name is too long (max ${MAX_TEMPLATE_NAME_LENGTH} characters).`,
    };
  }
  // Disallow potentially dangerous characters for display safety
  if (/[<>"'`]/.test(trimmed)) {
    return { valid: false, reason: 'Template name contains invalid characters.' };
  }
  return { valid: true };
}

/**
 * Sanitize a plain-text string for safe insertion into DOM text nodes.
 * Does NOT allow HTML.
 * @param {string} str
 * @returns {string}
 */
export function sanitizeText(str) {
  if (typeof str !== 'string') return '';
  return str.replace(/[<>&"']/g, (c) =>
    ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;' }[c])
  );
}

/**
 * Check whether the current page URL matches Meesho Supplier Panel catalog pages.
 * @param {string} url
 * @returns {boolean}
 */
export function isMeeshoCatalogPage(url) {
  if (!url) return false;
  try {
    const u = new URL(url);
    if (u.hostname !== 'supplier.meesho.com') return false;
    return u.pathname.includes('/cataloging/') || u.pathname.includes('/catalogs/');
  } catch {
    return false;
  }
}
