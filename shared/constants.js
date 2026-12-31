// shared/constants.js  — v2
// Single source of truth for ALL supported catalog fields.
// Used by content.js (inlined), popup.js (inlined), and shared modules.

export const SCHEMA_VERSION = 3;   // bumped from 2 → 3 to trigger migration for new dropdown fields

export const STORAGE_KEYS = {
  TEMPLATES: 'mca_templates',
  DRAFT: 'mca_draft',
  SETTINGS: 'mca_settings',
  SCHEMA_VERSION: 'mca_schema_version',
};

export const MAX_IMPORT_BYTES = 500 * 1024;
export const DEBOUNCE_MS = 800;
export const MAX_TEMPLATE_NAME_LENGTH = 80;

// ─── Supported Meesho catalog page URL patterns ────────────────────────────────
export const MEESHO_CATALOG_PATTERNS = [
  /supplier\.meesho\.com\/panel\/.*\/cataloging\/.*\/catalogs\/.*/,
  /supplier\.meesho\.com\/panel\/.*\/new\/cataloging\/.*/,
];

// ─── Global Field Registry ────────────────────────────────────────────────────
// type: 'text' | 'number' | 'textarea' | 'native-select' | 'custom-dropdown'
// aliases: all normalized label strings that identify this field on the page.
//   Normalization: lowercase, strip parentheticals, replace non-alnum with space,
//   collapse whitespace, trim.
// triggerSelector: CSS selector for the clickable trigger of a custom dropdown
//   (leave null to auto-detect from the detected element itself).

export const FIELD_REGISTRY = {
  gst: {
    key: 'gst',
    label: 'GST',
    type: 'custom-dropdown',
    aliases: [
      'gst', 'gst ', 'gst%', 'gst percentage', 'gst rate',
      'goods and services tax',
    ],
  },
  netWeight: {
    key: 'netWeight',
    label: 'Net Weight',
    type: 'number',
    aliases: [
      'net weight', 'net weight in grams', 'weight grams',
      'net wt', 'net weight g', 'weight in grams',
    ],
  },
  hsnCode: {
    key: 'hsnCode',
    label: 'HSN Code',
    type: 'custom-dropdown',
    aliases: [
      'hsn code', 'hsn', 'hsn no', 'hsn number',
      'harmonized system nomenclature',
    ],
  },
  netQuantity: {
    key: 'netQuantity',
    label: 'Net Quantity',
    type: 'custom-dropdown',
    aliases: [
      'net quantity', 'net quantity n', 'net qty', 'quantity n',
      'net quantity pieces',
    ],
  },
  genericName: {
    key: 'genericName',
    label: 'Generic Name',
    type: 'custom-dropdown',
    aliases: [
      'generic name', 'generic product name', 'product generic name',
    ],
  },
  countryOfOrigin: {
    key: 'countryOfOrigin',
    label: 'Country of Origin',
    type: 'custom-dropdown',
    aliases: [
      'country of origin', 'country', 'origin country', 'made in',
      'manufactured in',
    ],
  },
  fabric: {
    key: 'fabric',
    label: 'Fabric',
    type: 'custom-dropdown',
    aliases: [
      'fabric', 'fabric type', 'material', 'fabric material',
      'cloth material', 'garment fabric', 'base fabric', 'primary fabric',
      'top fabric', 'bottom fabric',
    ],
  },
  manufacturerAddress: {
    key: 'manufacturerAddress',
    label: 'Manufacturer Address',
    type: 'textarea',
    aliases: [
      'manufacturer address',
      'manufacturer importer address',
      'importer address',
      'manufacturer or importer address',
      'manufacturer details',
      'address',
    ],
  },
  manufacturerPincode: {
    key: 'manufacturerPincode',
    label: 'Manufacturer Pincode',
    type: 'text',
    aliases: [
      'manufacturer pincode', 'manufacturer pin code',
      'pincode', 'pin code', 'zip code', 'postal code',
    ],
  },
  fitShape: {
    key: 'fitShape',
    label: 'Fit/Shape',
    type: 'custom-dropdown',
    aliases: [
      'fit shape', 'fit', 'shape', 'fit type', 'garment fit',
      'fit or shape',
    ],
  },
  type: {
    key: 'type',
    label: 'Type',
    type: 'custom-dropdown',
    aliases: [
      'type', 'garment type', 'product type', 'top type', 'bottom type',
      'dress type', 'kurta type', 'apparel type',
    ],
  },
  length: {
    key: 'length',
    label: 'Length',
    type: 'custom-dropdown',
    aliases: [
      'length', 'garment length', 'dress length', 'top length',
    ],
  },
  neckCollar: {
    key: 'neckCollar',
    label: 'Neck/Collar',
    type: 'custom-dropdown',
    aliases: [
      'neck collar', 'neck collar type', 'neck or collar', 'neck neckline',
      'collar neck', 'neck type', 'collar type', 'neckline type',
      'neck', 'collar', 'neckline',
    ],
  },
  patternAndPrint: {
    key: 'patternAndPrint',
    label: 'Pattern and Print',
    type: 'custom-dropdown',
    aliases: [
      'pattern and print', 'pattern print', 'print or pattern type',
      'print and pattern', 'print pattern', 'pattern or print',
      'print',
    ],
  },
  patternType: {
    key: 'patternType',
    label: 'Pattern Type',
    type: 'custom-dropdown',
    aliases: [
      'pattern type', 'garment pattern type', 'print type',
      'pattern', 'design', 'top pattern', 'bottom pattern',
    ],
  },
  sleeveLength: {
    key: 'sleeveLength',
    label: 'Sleeve Length',
    type: 'custom-dropdown',
    aliases: [
      'sleeve length', 'sleeve type', 'sleeves', 'sleeve',
    ],
  },
  sleeveStyling: {
    key: 'sleeveStyling',
    label: 'Sleeve Styling',
    type: 'custom-dropdown',
    aliases: [
      'sleeve styling', 'sleeve style', 'styling sleeve', 'sleeve design',
    ],
  },
  surfaceStyling: {
    key: 'surfaceStyling',
    label: 'Surface Styling',
    type: 'custom-dropdown',
    aliases: [
      'surface styling', 'surface styling ornamentation',
      'surface styling or ornamentation', 'ornamentation',
      'surface ornamentation', 'surface design',
    ],
  },
  color: {
    key: 'color',
    label: 'Color',
    type: 'custom-dropdown',
    aliases: [
      'color', 'colour', 'garment color', 'product color', 'shade', 'base color',
      'top color', 'bottom color',
    ],
  },
  closure: {
    key: 'closure',
    label: 'Closure',
    type: 'custom-dropdown',
    aliases: [
      'closure', 'closure type', 'garment closure', 'dress closure',
      'front closure', 'closure style', 'fastening', 'back closure',
      'button closure', 'zip closure', 'zipper closure',
    ],
  },
  pocketStyle: {
    key: 'pocketStyle',
    label: 'Pocket Style',
    type: 'custom-dropdown',
    aliases: [
      'pocket style', 'pocket', 'pockets', 'pocket type', 'pocket design',
      'number of pockets', 'pocket detail', 'pockets style',
      'front pocket', 'side pocket',
    ],
  },
  productName: {
    key: 'productName',
    label: 'Product Name',
    type: 'text',
    aliases: [
      'product name', 'item name', 'title', 'product title',
    ],
  },
  styleCode: {
    key: 'styleCode',
    label: 'Style Code',
    type: 'text',
    aliases: [
      'style code product id optional', 'style code product id', 'style code',
      'product id', 'style id', 'sku', 'sku id',
    ],
  },
  manufacturerName: {
    key: 'manufacturerName',
    label: 'Manufacturer Name',
    type: 'text',
    aliases: [
      'manufacturer name', 'maker name', 'producer name',
    ],
  },
  packerName: {
    key: 'packerName',
    label: 'Packer Name',
    type: 'text',
    aliases: [
      'packer name',
    ],
  },
  packerAddress: {
    key: 'packerAddress',
    label: 'Packer Address',
    type: 'textarea',
    aliases: [
      'packer address',
      'packer details',
    ],
  },
  packerPincode: {
    key: 'packerPincode',
    label: 'Packer Pincode',
    type: 'text',
    aliases: [
      'packer pincode', 'packer pin code',
    ],
  },
  importerName: {
    key: 'importerName',
    label: 'Importer Name',
    type: 'text',
    aliases: [
      'importer name',
    ],
  },
  importerAddress: {
    key: 'importerAddress',
    label: 'Importer Address',
    type: 'textarea',
    aliases: [
      'importer address',
    ],
  },
  // Legacy backward-compatibility aliases
  neck: {
    key: 'neck',
    label: 'Neck (Legacy)',
    type: 'custom-dropdown',
    aliases: [
      'neck', 'neckline',
    ],
  },
  pattern: {
    key: 'pattern',
    label: 'Pattern (Legacy)',
    type: 'custom-dropdown',
    aliases: [
      'pattern',
    ],
  },
};

// ─── Size-row Field Registry ──────────────────────────────────────────────────
// These appear per-size in a table/grid, not as standalone form fields.
export const SIZE_FIELD_REGISTRY = {
  inventory: {
    key: 'inventory',
    label: 'Inventory',
    type: 'number',
    aliases: [
      'inventory', 'qty', 'quantity', 'stock', 'available quantity',
      'available stock', 'available inventory',
    ],
  },
  chestSize: {
    key: 'chestSize',
    label: 'Chest Size* (INCH)',
    type: 'text',
    aliases: [
      'chest size inch', 'chest size in inch', 'chest size in', 'chest size',
      'chest inch', 'chest in', 'chest', 'top chest size', 'bottom chest size',
      'chest size inch optional',
    ],
  },
  bustSize: {
    key: 'bustSize',
    label: 'Bust Size (INCH)',
    type: 'text',
    aliases: [
      'bust size inch', 'bust size in inch', 'bust size in', 'bust size',
      'bust inch', 'bust in', 'bust',
      'top bust size', 'bottom bust size',
    ],
  },
  lengthSize: {
    key: 'lengthSize',
    label: 'Length Size (INCH)',
    type: 'text',
    aliases: [
      'length size inch', 'length size in inch', 'length size in', 'length size',
      'length inch', 'length in', 'length', 'garment length inch', 'garment length',
      'top length size', 'bottom length size',
    ],
  },
  hipSize: {
    key: 'hipSize',
    label: 'Hip Size (INCH)',
    type: 'text',
    aliases: [
      'hip size inch', 'hip size in inch', 'hip size in', 'hip size',
      'hip inch', 'hip in', 'hip',
      'top hip size', 'bottom hip size',
    ],
  },
  shoulderSize: {
    key: 'shoulderSize',
    label: 'Shoulder Size (INCH)',
    type: 'text',
    aliases: [
      'shoulder size inch', 'shoulder size in inch', 'shoulder size in',
      'shoulder size', 'shoulder inch', 'shoulder in', 'shoulder',
    ],
  },
  waistSize: {
    key: 'waistSize',
    label: 'Waist Size (INCH)',
    type: 'text',
    aliases: [
      'waist size inch', 'waist size in inch', 'waist size in',
      'waist size', 'waist inch', 'waist in', 'waist',
      'top waist size', 'bottom waist size',
    ],
  },
  weightKg: {
    key: 'weightKg',
    label: 'Weight (kg)',
    type: 'number',
    aliases: [
      'weight kg', 'wt kg', 'weight in kg', 'weight in kgs', 'weight kilogram',
      'kids weight in kgs kilogram', 'kids weight in kgs', 'kids weight kilogram',
      'kids weight', 'wt', 'weight',
    ],
  },
  meeshoPrice: {
    key: 'meeshoPrice',
    label: 'Meesho Price',
    type: 'number',
    aliases: ['meesho price'],
  },
  returnDiscount: {
    key: 'returnDiscount',
    label: 'Wrong/Defective Return Discount',
    type: 'number',
    aliases: ['wrong defective return discount', 'return discount', 'defective return discount'],
  },
  mrp: {
    key: 'mrp',
    label: 'MRP',
    type: 'number',
    aliases: ['mrp'],
  },
  skuId: {
    key: 'skuId',
    label: 'SKU ID',
    type: 'text',
    aliases: ['sku id optional', 'sku id'],
  },
  // Backward compatibility alias for kidsWeightKg
  kidsWeightKg: {
    key: 'kidsWeightKg',
    label: 'Kids Weight (In Kgs)',
    type: 'number',
    aliases: [
      'kids weight in kgs kilogram', 'kids weight in kgs',
      'kids weight kilogram', 'kids weight', 'weight kg',
      'weight in kgs', 'weight kilogram', 'weight in kg',
    ],
  },
};

export const SIZE_ROW_FIELDS = [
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


// ─── Human-readable labels (used in popup) ────────────────────────────────────
// Derived from FIELD_REGISTRY so both always stay in sync.
export const FIELD_LABELS_MAP = Object.fromEntries(
  Object.entries(FIELD_REGISTRY).map(([k, v]) => [k, v.label])
);

// ─── Status messages ──────────────────────────────────────────────────────────
export const STATUS_MESSAGES = {
  NOT_MEESHO: 'Not a Meesho Supplier Panel page.',
  NO_FORM: 'No catalog form detected on this page.',
  FORM_DETECTED: 'Catalog form detected.',
  DRAFT_SAVED: 'Draft saved locally.',
  TEMPLATE_SAVED: 'Template saved successfully.',
  AUTOFILL_DONE: 'Autofill complete.',
  IDLE: 'Ready.',
};
